import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { Test } from '@nestjs/testing';
import type { EventName } from '../src/events/domain-events.js';
import { EventBus } from '../src/events/event-bus.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { TasksModule } from '../src/tasks/tasks.module.js';
import { TasksService } from '../src/tasks/tasks.service.js';

const EVENTS: EventName[] = ['task.created', 'task.updated', 'task.moved', 'task.deleted', 'task.assigned'];

describe('TasksService with PostgreSQL', () => {
  let service: TasksService;
  let prisma: PrismaService;
  let seen: { name: EventName; payload: unknown }[] = [];
  const prefix = `tasks-${randomUUID()}`;
  const actorId = randomUUID();
  const makeUser = (suffix: string) =>
    prisma.user.create({ data: { email: `${prefix}-${suffix}@example.com`, displayName: 'Test User' } });
  const makeProject = async (suffix: string, members: { id: string }[] = []) => {
    const org = await prisma.organization.create({
      data: { name: `${prefix}-${suffix}`, memberships: { create: members.map((user) => ({ userId: user.id })) } },
    });
    const project = await prisma.project.create({ data: { orgId: org.id, name: 'Project' } });
    return { orgId: org.id, projectId: project.id };
  };
  const rejectionCode = async (promise: Promise<unknown>) => {
    const error = await promise.then(
      () => undefined,
      (caught: { getResponse?: () => { code?: string } }) => caught,
    );
    return error?.getResponse?.().code;
  };
  const column = async (projectId: string, status: 'TODO' | 'IN_PROGRESS' | 'DONE') =>
    (await prisma.task.findMany({ where: { projectId, status }, orderBy: { position: 'asc' } })).map((task) => `${task.title}:${task.position}`);

  beforeAll(async () => {
    const url = process.env.TEST_DATABASE_URL;
    if (!url || !new URL(url).pathname.endsWith('_test')) {
      throw new Error('TEST_DATABASE_URL must point to a dedicated database whose name ends in _test');
    }
    process.env.DATABASE_URL = url;
    const module = await Test.createTestingModule({ imports: [TasksModule] }).compile();
    await module.init();
    service = module.get(TasksService);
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

  it('creates tasks at the end of their column, TODO by default, and emits task.created', async () => {
    const { orgId, projectId } = await makeProject('create');

    const first = await service.create(actorId, orgId, projectId, { title: 'first', description: 'text' });
    await service.create(actorId, orgId, projectId, { title: 'second' });
    await service.create(actorId, orgId, projectId, { title: 'doing', status: 'IN_PROGRESS' });

    expect(first).toMatchObject({ projectId, title: 'first', description: 'text', status: 'TODO', position: 0, version: 1, assigneeId: null, dueDate: null });
    expect(await column(projectId, 'TODO')).toEqual(['first:0', 'second:1']);
    expect(await column(projectId, 'IN_PROGRESS')).toEqual(['doing:0']);
    expect(seen.map((event) => event.name)).toEqual(['task.created', 'task.created', 'task.created']);
    expect(seen[0]).toMatchObject({ name: 'task.created', payload: { actorId, orgId, projectId, entityId: first.id,
        task: {
          id: first.id,
          projectId,
          title: 'first',
          description: 'text',
          status: 'TODO',
          dueDate: null,
          assigneeId: null,
          position: 0,
          version: 1,
          createdAt: first.createdAt.toISOString(),
        },
      },
    });
  });

  it('keeps the due date and emits task.assigned when it is created with a member of the organization as assignee', async () => {
    const member = await makeUser('assignee');
    const { orgId, projectId } = await makeProject('assigned', [member]);
    const dueDate = new Date('2027-01-15T10:00:00.000Z');

    const task = await service.create(actorId, orgId, projectId, { title: 'assigned', dueDate, assigneeId: member.id });

    expect(task).toMatchObject({ assigneeId: member.id, dueDate });
    expect(seen).toEqual([
      expect.objectContaining({
        name: 'task.created',
        payload: expect.objectContaining({
          actorId,
          orgId,
          projectId,
          entityId: task.id,
          task: expect.objectContaining({ id: task.id, title: 'assigned', assigneeId: member.id }),
        }),
      }),
      { name: 'task.assigned', payload: { actorId, orgId, projectId, entityId: task.id, assigneeId: member.id } },
    ]);
  });

  it('refuses an unknown project, a project of another organization and an assignee who is not a member, without creating or emitting', async () => {
    const stranger = await makeUser('stranger');
    const mine = await makeProject('refuse-mine');
    const other = await makeProject('refuse-other');

    expect(await rejectionCode(service.create(actorId, mine.orgId, randomUUID(), { title: 'x' }))).toBe('PROJECT_NOT_FOUND');
    expect(await rejectionCode(service.create(actorId, mine.orgId, other.projectId, { title: 'x' }))).toBe('PROJECT_NOT_FOUND');
    expect(await rejectionCode(service.create(actorId, mine.orgId, mine.projectId, { title: 'x', assigneeId: stranger.id }))).toBe('ASSIGNEE_NOT_MEMBER');
    expect(await prisma.task.count({ where: { projectId: { in: [mine.projectId, other.projectId] } } })).toBe(0);
    expect(seen).toEqual([]);
  });

  it('lists the tasks of a project in board order and answers PROJECT_NOT_FOUND for another organization', async () => {
    const mine = await makeProject('list-mine');
    const other = await makeProject('list-other');
    await service.create(actorId, mine.orgId, mine.projectId, { title: 'done', status: 'DONE' });
    await service.create(actorId, mine.orgId, mine.projectId, { title: 'todo-1' });
    await service.create(actorId, mine.orgId, mine.projectId, { title: 'doing', status: 'IN_PROGRESS' });
    await service.create(actorId, mine.orgId, mine.projectId, { title: 'todo-2' });
    await service.create(actorId, other.orgId, other.projectId, { title: 'foreign' });

    const listed = await service.listForProject(mine.orgId, mine.projectId);

    expect(listed.map((task) => task.title)).toEqual(['todo-1', 'todo-2', 'doing', 'done']);
    expect(await rejectionCode(service.listForProject(mine.orgId, other.projectId))).toBe('PROJECT_NOT_FOUND');
    expect(await rejectionCode(service.listForProject(mine.orgId, randomUUID()))).toBe('PROJECT_NOT_FOUND');
  });

  it('reads, changes, moves and deletes a task only through its own project and organization', async () => {
    const mine = await makeProject('scope-mine');
    const other = await makeProject('scope-other');
    const task = await service.create(actorId, mine.orgId, mine.projectId, { title: 'mine' });
    seen = [];

    // Moving locks the project first, so a project that is not in the organization gives PROJECT_NOT_FOUND.
    for (const [orgId, projectId, moveCode] of [
      [other.orgId, mine.projectId, 'PROJECT_NOT_FOUND'],
      [mine.orgId, other.projectId, 'PROJECT_NOT_FOUND'],
      [other.orgId, other.projectId, 'TASK_NOT_FOUND'],
    ] as const) {
      expect(await rejectionCode(service.get(orgId, projectId, task.id))).toBe('TASK_NOT_FOUND');
      expect(await rejectionCode(service.update(actorId, orgId, projectId, task.id, 1, { title: 'hacked' }))).toBe('TASK_NOT_FOUND');
      expect(await rejectionCode(service.move(actorId, orgId, projectId, task.id, 1, { status: 'DONE', position: 0 }))).toBe(moveCode);
      expect(await rejectionCode(service.remove(actorId, orgId, projectId, task.id))).toBe('TASK_NOT_FOUND');
    }
    expect(await prisma.task.findUniqueOrThrow({ where: { id: task.id } })).toMatchObject({ title: 'mine', status: 'TODO', version: 1 });
    expect(seen).toEqual([]);
  });

  it('changes only the given fields, clears them with null, raises the version and emits task.updated', async () => {
    const { orgId, projectId } = await makeProject('update');
    const dueDate = new Date('2027-02-01T00:00:00.000Z');
    const task = await service.create(actorId, orgId, projectId, { title: 'one', description: 'text', dueDate });
    seen = [];

    const renamed = await service.update(actorId, orgId, projectId, task.id, 1, { title: 'two' });
    expect(renamed).toMatchObject({ title: 'two', description: 'text', dueDate, version: 2, status: 'TODO', position: 0 });

    const cleared = await service.update(actorId, orgId, projectId, task.id, 2, { description: null, dueDate: null });
    expect(cleared).toMatchObject({ title: 'two', description: null, dueDate: null, version: 3 });
    expect(seen).toEqual([
      expect.objectContaining({
        name: 'task.updated',
        payload: expect.objectContaining({
          actorId,
          orgId,
          projectId,
          entityId: task.id,
          task: expect.objectContaining({ id: task.id, title: 'two', version: 2, description: 'text' }),
        }),
      }),
      expect.objectContaining({
        name: 'task.updated',
        payload: expect.objectContaining({
          actorId,
          orgId,
          projectId,
          entityId: task.id,
          task: expect.objectContaining({ id: task.id, title: 'two', version: 3, description: null, dueDate: null }),
        }),
      }),
    ]);
  });

  it('refuses a change made on an old version, without changing or emitting anything', async () => {
    const { orgId, projectId } = await makeProject('conflict');
    const task = await service.create(actorId, orgId, projectId, { title: 'one' });
    await service.update(actorId, orgId, projectId, task.id, 1, { title: 'two' });
    seen = [];

    expect(await rejectionCode(service.update(actorId, orgId, projectId, task.id, 1, { title: 'three' }))).toBe('TASK_VERSION_CONFLICT');
    expect(await rejectionCode(service.move(actorId, orgId, projectId, task.id, 1, { status: 'DONE', position: 0 }))).toBe('TASK_VERSION_CONFLICT');
    expect(await rejectionCode(service.update(actorId, orgId, projectId, randomUUID(), 1, { title: 'x' }))).toBe('TASK_NOT_FOUND');
    expect(await prisma.task.findUniqueOrThrow({ where: { id: task.id } })).toMatchObject({ title: 'two', status: 'TODO', version: 2 });
    expect(seen).toEqual([]);
  });

  it('emits task.assigned only when the assignee changes to someone else, and refuses a non member', async () => {
    const ann = await makeUser('ann');
    const bob = await makeUser('bob');
    const stranger = await makeUser('not-a-member');
    const { orgId, projectId } = await makeProject('reassign', [ann, bob]);
    const task = await service.create(actorId, orgId, projectId, { title: 'one' });
    seen = [];

    await service.update(actorId, orgId, projectId, task.id, 1, { assigneeId: ann.id });
    await service.update(actorId, orgId, projectId, task.id, 2, { assigneeId: ann.id, title: 'again' });
    await service.update(actorId, orgId, projectId, task.id, 3, { assigneeId: bob.id });
    await service.update(actorId, orgId, projectId, task.id, 4, { assigneeId: null });
    expect(await rejectionCode(service.update(actorId, orgId, projectId, task.id, 5, { assigneeId: stranger.id }))).toBe('ASSIGNEE_NOT_MEMBER');

    expect(seen.filter((event) => event.name === 'task.assigned').map((event) => (event.payload as { assigneeId: string }).assigneeId)).toEqual([ann.id, bob.id]);
    expect(seen.filter((event) => event.name === 'task.updated')).toHaveLength(4);
    expect(await prisma.task.findUniqueOrThrow({ where: { id: task.id } })).toMatchObject({ assigneeId: null, version: 5 });
  });

  it('moves a task inside its column and renumbers the others', async () => {
    const { orgId, projectId } = await makeProject('move-inside');
    const a = await service.create(actorId, orgId, projectId, { title: 'a' });
    const b = await service.create(actorId, orgId, projectId, { title: 'b' });
    const c = await service.create(actorId, orgId, projectId, { title: 'c' });
    const d = await service.create(actorId, orgId, projectId, { title: 'd' });
    seen = [];

    const moved = await service.move(actorId, orgId, projectId, d.id, 1, { status: 'TODO', position: 1 });
    expect(moved).toMatchObject({ title: 'd', status: 'TODO', position: 1, version: 2 });
    expect(await column(projectId, 'TODO')).toEqual(['a:0', 'd:1', 'b:2', 'c:3']);

    await service.move(actorId, orgId, projectId, a.id, 1, { status: 'TODO', position: 99 });
    expect(await column(projectId, 'TODO')).toEqual(['d:0', 'b:1', 'c:2', 'a:3']);

    await service.move(actorId, orgId, projectId, c.id, 1, { status: 'TODO', position: -5 });
    expect(await column(projectId, 'TODO')).toEqual(['c:0', 'd:1', 'b:2', 'a:3']);
    expect(seen.map((event) => event.name)).toEqual(['task.moved', 'task.moved', 'task.moved']);
    expect(b.version).toBe(1);
  });

  it('moves a task to another column at the given place and leaves the other columns alone', async () => {
    const { orgId, projectId } = await makeProject('move-across');
    const todo = await service.create(actorId, orgId, projectId, { title: 'todo' });
    await service.create(actorId, orgId, projectId, { title: 'doing-1', status: 'IN_PROGRESS' });
    await service.create(actorId, orgId, projectId, { title: 'doing-2', status: 'IN_PROGRESS' });
    await service.create(actorId, orgId, projectId, { title: 'done', status: 'DONE' });
    seen = [];

    await service.move(actorId, orgId, projectId, todo.id, 1, { status: 'IN_PROGRESS', position: 1 });
    expect(seen).toEqual([{ name: 'task.moved', payload: { actorId, orgId, projectId, entityId: todo.id, from: 'TODO', to: 'IN_PROGRESS', position: 1, version: 2 } }]);

    expect(await column(projectId, 'TODO')).toEqual([]);
    expect(await column(projectId, 'IN_PROGRESS')).toEqual(['doing-1:0', 'todo:1', 'doing-2:2']);
    expect(await column(projectId, 'DONE')).toEqual(['done:0']);
    expect(await prisma.task.findUniqueOrThrow({ where: { id: todo.id } })).toMatchObject({ status: 'IN_PROGRESS', position: 1, version: 2 });
  });

  it('gives different positions to tasks created or moved at the same time', async () => {
    const { orgId, projectId } = await makeProject('concurrent');

    const created = await Promise.all(Array.from({ length: 20 }, (_, index) => service.create(actorId, orgId, projectId, { title: `t${index}` })));
    expect((await prisma.task.findMany({ where: { projectId }, select: { position: true } })).map((task) => task.position).sort((x, y) => x - y)).toEqual(
      Array.from({ length: 20 }, (_, index) => index),
    );

    await Promise.all(created.slice(0, 10).map((task) => service.move(actorId, orgId, projectId, task.id, 1, { status: 'DONE', position: 0 })));
    const done = (await prisma.task.findMany({ where: { projectId, status: 'DONE' }, select: { position: true } })).map((task) => task.position).sort((x, y) => x - y);
    expect(done).toEqual(Array.from({ length: 10 }, (_, index) => index));
  });

  it('deletes a task and emits task.deleted, and answers TASK_NOT_FOUND the second time', async () => {
    const { orgId, projectId } = await makeProject('remove');
    const task = await service.create(actorId, orgId, projectId, { title: 'bye' });
    seen = [];

    await service.remove(actorId, orgId, projectId, task.id);

    expect(await prisma.task.count({ where: { projectId } })).toBe(0);
    expect(seen).toEqual([{ name: 'task.deleted', payload: { actorId, orgId, projectId, entityId: task.id } }]);
    expect(await rejectionCode(service.remove(actorId, orgId, projectId, task.id))).toBe('TASK_NOT_FOUND');
  });

  it('disappears with its project, and survives the deletion of its assignee without an assignee', async () => {
    const member = await makeUser('deleted-assignee');
    const { orgId, projectId } = await makeProject('cascade', [member]);
    const task = await service.create(actorId, orgId, projectId, { title: 'orphan', assigneeId: member.id });

    await prisma.user.delete({ where: { id: member.id } });
    expect(await prisma.task.findUniqueOrThrow({ where: { id: task.id } })).toMatchObject({ assigneeId: null, title: 'orphan' });

    await prisma.project.delete({ where: { id: projectId } });
    expect(await prisma.task.count({ where: { id: task.id } })).toBe(0);
  });
});
