import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { Test } from '@nestjs/testing';
import { CommentsModule } from '../src/comments/comments.module.js';
import { CommentsService } from '../src/comments/comments.service.js';
import type { EventName } from '../src/events/domain-events.js';
import { EventBus } from '../src/events/event-bus.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { TasksService } from '../src/tasks/tasks.service.js';

const EVENTS: EventName[] = ['comment.created', 'comment.updated', 'comment.deleted'];

describe('CommentsService with PostgreSQL', () => {
  let service: CommentsService;
  let tasks: TasksService;
  let prisma: PrismaService;
  let seen: { name: EventName; payload: unknown }[] = [];
  const prefix = `comments-${randomUUID()}`;
  const makeUser = (suffix: string) =>
    prisma.user.create({ data: { email: `${prefix}-${suffix}@example.com`, displayName: `User ${suffix}` } });
  const makeOrgWithTask = async (suffix: string) => {
    const [moderator, member, guest] = await Promise.all(['moderator', 'member', 'guest'].map((role) => makeUser(`${suffix}-${role}`)));
    const org = await prisma.organization.create({
      data: {
        name: `${prefix}-${suffix}`,
        memberships: {
          create: [
            { userId: moderator!.id, role: 'MODERATOR' },
            { userId: member!.id, role: 'MEMBER' },
            { userId: guest!.id, role: 'GUEST' },
          ],
        },
      },
    });
    const project = await prisma.project.create({ data: { orgId: org.id, name: 'Project' } });
    const task = await prisma.task.create({ data: { projectId: project.id, title: 'Task', position: 0 } });
    return { moderator: moderator!, member: member!, guest: guest!, orgId: org.id, projectId: project.id, taskId: task.id };
  };
  const rejectionCode = async (promise: Promise<unknown>) => {
    const error = await promise.then(
      () => undefined,
      (caught: { getResponse?: () => { code?: string } }) => caught,
    );
    return error?.getResponse?.().code;
  };

  beforeAll(async () => {
    const url = process.env.TEST_DATABASE_URL;
    if (!url || !new URL(url).pathname.endsWith('_test')) {
      throw new Error('TEST_DATABASE_URL must point to a dedicated database whose name ends in _test');
    }
    process.env.DATABASE_URL = url;
    const module = await Test.createTestingModule({ imports: [CommentsModule] }).compile();
    await module.init();
    service = module.get(CommentsService);
    tasks = module.get(TasksService, { strict: false });
    prisma = module.get(PrismaService, { strict: false });
    const bus = module.get(EventBus, { strict: false });
    for (const name of EVENTS) bus.on(name, (payload) => void seen.push({ name, payload }));
  });

  beforeEach(() => {
    seen = [];
  });

  afterAll(async () => {
    if (!prisma) return;
    try {
      await prisma.organization.deleteMany({ where: { name: { startsWith: prefix } } });
      await prisma.user.deleteMany({ where: { email: { startsWith: prefix } } });
    } finally {
      await prisma.$disconnect();
    }
  });

  it('creates a comment with its author, exposes only id and name of the author, and emits comment.created', async () => {
    const { member, orgId, projectId, taskId } = await makeOrgWithTask('create');

    const comment = await service.create(member.id, orgId, projectId, taskId, 'first');

    expect(comment).toEqual({
      id: expect.any(String),
      taskId,
      text: 'first',
      createdAt: expect.any(Date),
      author: { id: member.id, displayName: 'User create-member' },
    });
    expect(await prisma.comment.findUniqueOrThrow({ where: { id: comment.id } })).toMatchObject({ authorId: member.id, taskId, text: 'first' });
    expect(seen).toEqual([
      { name: 'comment.created', payload: { actorId: member.id, orgId, projectId, taskId, entityId: comment.id } },
    ]);
  });

  it('lists the comments of a task oldest first, and no comment of another task', async () => {
    const { moderator, member, orgId, projectId, taskId } = await makeOrgWithTask('list');
    const other = await prisma.task.create({ data: { projectId, title: 'Other', position: 1 } });
    const first = await service.create(member.id, orgId, projectId, taskId, 'one');
    const second = await service.create(moderator.id, orgId, projectId, taskId, 'two');
    await service.create(member.id, orgId, projectId, other.id, 'elsewhere');

    const listed = await service.listForTask(orgId, projectId, taskId);

    expect(listed.map(({ id, text, author }) => ({ id, text, author: author?.id }))).toEqual([
      { id: first.id, text: 'one', author: member.id },
      { id: second.id, text: 'two', author: moderator.id },
    ]);
  });

  it('answers TASK_NOT_FOUND for a task of another project or organization, and writes nothing', async () => {
    const mine = await makeOrgWithTask('scope-mine');
    const theirs = await makeOrgWithTask('scope-theirs');
    const stored = await service.create(theirs.member.id, theirs.orgId, theirs.projectId, theirs.taskId, 'secret');
    seen = [];

    for (const [orgId, projectId] of [
      [mine.orgId, mine.projectId],
      [theirs.orgId, mine.projectId],
      [mine.orgId, theirs.projectId],
    ] as const) {
      expect(await rejectionCode(service.listForTask(orgId, projectId, theirs.taskId))).toBe('TASK_NOT_FOUND');
      expect(await rejectionCode(service.create(mine.member.id, orgId, projectId, theirs.taskId, 'x'))).toBe('TASK_NOT_FOUND');
      expect(await rejectionCode(service.remove(mine.moderator.id, orgId, projectId, theirs.taskId, stored.id))).toBe('TASK_NOT_FOUND');
    }
    expect(await prisma.comment.findMany({ where: { taskId: theirs.taskId } })).toMatchObject([{ id: stored.id, text: 'secret' }]);
    expect(seen).toEqual([]);
  });

  it('answers TASK_NOT_FOUND when the task is deleted between the check and the insert', async () => {
    const { member, orgId, projectId } = await makeOrgWithTask('vanished');
    const get = vi.spyOn(tasks, 'get').mockResolvedValueOnce({} as Awaited<ReturnType<TasksService['get']>>);

    expect(await rejectionCode(service.create(member.id, orgId, projectId, randomUUID(), 'x'))).toBe('TASK_NOT_FOUND');
    get.mockRestore();
    expect(seen).toEqual([]);
  });

  it('lets the author delete their own comment and emits comment.deleted', async () => {
    const { member, orgId, projectId, taskId } = await makeOrgWithTask('own');
    const comment = await service.create(member.id, orgId, projectId, taskId, 'mine');
    seen = [];

    await service.remove(member.id, orgId, projectId, taskId, comment.id);

    expect(await prisma.comment.findUnique({ where: { id: comment.id } })).toBeNull();
    expect(seen).toEqual([
      { name: 'comment.deleted', payload: { actorId: member.id, orgId, projectId, taskId, entityId: comment.id, notifyUserIds: [member.id] } },
    ]);
  });

  it('lets a moderator delete the comment of someone else, but not a member, a guest or a stranger', async () => {
    const { moderator, member, guest, orgId, projectId, taskId } = await makeOrgWithTask('others');
    const stranger = await makeUser('others-stranger');
    const colleague = await makeUser('others-colleague');
    await prisma.membership.create({ data: { userId: colleague.id, orgId, role: 'MEMBER' } });
    const written = await service.create(member.id, orgId, projectId, taskId, 'by member');
    seen = [];

    for (const actor of [colleague, guest, stranger]) {
      expect(await rejectionCode(service.remove(actor.id, orgId, projectId, taskId, written.id))).toBe('INSUFFICIENT_ROLE');
    }
    expect(await prisma.comment.count({ where: { id: written.id } })).toBe(1);
    expect(seen).toEqual([]);

    await service.remove(moderator.id, orgId, projectId, taskId, written.id);
    expect(await prisma.comment.count({ where: { id: written.id } })).toBe(0);
    expect(seen.map(({ name }) => name)).toEqual(['comment.deleted']);
  });

  it('answers COMMENT_NOT_FOUND for an unknown comment and for one that belongs to another task', async () => {
    const { member, moderator, orgId, projectId, taskId } = await makeOrgWithTask('missing');
    const other = await prisma.task.create({ data: { projectId, title: 'Other', position: 1 } });
    const elsewhere = await service.create(member.id, orgId, projectId, other.id, 'on the other task');
    seen = [];

    expect(await rejectionCode(service.remove(moderator.id, orgId, projectId, taskId, randomUUID()))).toBe('COMMENT_NOT_FOUND');
    expect(await rejectionCode(service.remove(moderator.id, orgId, projectId, taskId, elsewhere.id))).toBe('COMMENT_NOT_FOUND');
    expect(await prisma.comment.count({ where: { id: elsewhere.id } })).toBe(1);
    expect(seen).toEqual([]);
  });

  it('removes the comments with their task', async () => {
    const { member, orgId, projectId, taskId } = await makeOrgWithTask('cascade');
    const doomed = await prisma.task.create({ data: { projectId, title: 'Doomed', position: 1 } });
    await service.create(member.id, orgId, projectId, doomed.id, 'goes with the task');
    await service.create(member.id, orgId, projectId, taskId, 'stays on the other task');

    await prisma.task.delete({ where: { id: doomed.id } });

    expect(await prisma.comment.count({ where: { taskId: doomed.id } })).toBe(0);
    expect(await prisma.comment.count({ where: { taskId } })).toBe(1);
  });

  it('keeps the comments of a deleted user, listed like the others and with no author', async () => {
    const { moderator, member, orgId, projectId, taskId } = await makeOrgWithTask('orphan');
    const written = await service.create(member.id, orgId, projectId, taskId, 'stays after the account');
    const other = await service.create(moderator.id, orgId, projectId, taskId, 'by the moderator');

    await prisma.user.delete({ where: { id: member.id } });

    expect(await service.listForTask(orgId, projectId, taskId)).toMatchObject([
      { id: written.id, text: 'stays after the account', author: null },
      { id: other.id, author: { id: moderator.id } },
    ]);
    expect(await prisma.comment.findUniqueOrThrow({ where: { id: written.id } })).toMatchObject({ authorId: null });
  });

  it('lets only a moderator delete a comment whose author is gone', async () => {
    const { moderator, member, orgId, projectId, taskId } = await makeOrgWithTask('orphan-delete');
    const leaver = await makeUser('orphan-delete-leaver');
    await prisma.membership.create({ data: { userId: leaver.id, orgId, role: 'MEMBER' } });
    const orphan = await service.create(leaver.id, orgId, projectId, taskId, 'from someone gone');
    await prisma.user.delete({ where: { id: leaver.id } });

    expect(await rejectionCode(service.remove(member.id, orgId, projectId, taskId, orphan.id))).toBe('INSUFFICIENT_ROLE');
    expect(await prisma.comment.count({ where: { id: orphan.id } })).toBe(1);

    await service.remove(moderator.id, orgId, projectId, taskId, orphan.id);
    expect(await prisma.comment.count({ where: { id: orphan.id } })).toBe(0);
  });
});
