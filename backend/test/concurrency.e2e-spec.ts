import 'reflect-metadata';
import { type TestApp, type TestUser, startApp } from './support/http-app.js';

const sequence = (length: number) => Array.from({ length }, (_, index) => index);

const repeat = <T>(length: number, value: T) => sequence(length).map(() => value);

const cycle = <T>(items: T[], index: number) => items[index % items.length] as T;

describe('several users working at the same time', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await startApp('concurrency');
  });

  afterAll(async () => {
    await t?.close();
  });

  const makeBoard = async (suffix: string, moderator: TestUser, members: TestUser[]) => {
    const orgId = await t.makeOrg(suffix, [
      { user: moderator, role: 'MODERATOR' },
      ...members.map((user) => ({ user, role: 'MEMBER' as const })),
    ]);
    const project = await t.prisma.project.create({ data: { orgId, name: 'Board' } });
    return { orgId, projectId: project.id, tasksUrl: `/api/organizations/${orgId}/projects/${project.id}/tasks` };
  };

  it('keeps positions, versions and columns consistent while six users create, edit and move tasks', async () => {
    const moderator = await t.makeUser('board-moderator');
    const members = await Promise.all(sequence(5).map((index) => t.makeUser(`board-member-${index}`)));
    const users = [moderator, ...members];
    const { projectId, tasksUrl } = await makeBoard('board', moderator, members);

    const created = await Promise.all(
      sequence(18).map((index) => t.api().post(tasksUrl).set(t.as(cycle(users, index))).send({ title: `task ${index}` })),
    );
    expect(created.map(({ status }) => status)).toEqual(repeat(18, 201));
    expect(created.map(({ body }) => body.position as number).sort((a, b) => a - b)).toEqual(sequence(18));
    const ids = created.map(({ body }) => body.id as string);

    const edits = await Promise.all(
      ids.flatMap((id, index) =>
        [index, index + 1].map((author) =>
          t.api().patch(`${tasksUrl}/${id}`).set(t.as(cycle(users, author))).send({ version: 1, title: `edited by ${author}` }),
        ),
      ),
    );
    const refused = edits.filter(({ status }) => status === 409);
    expect(edits.filter(({ status }) => status === 200)).toHaveLength(18);
    expect(refused).toHaveLength(18);
    expect(refused.every(({ body }) => body.code === 'TASK_VERSION_CONFLICT')).toBe(true);

    const moves = await Promise.all(
      ids.map((id, index) =>
        t.api().patch(`${tasksUrl}/${id}/move`).set(t.as(cycle(users, index))).send({ version: 2, status: 'DONE', position: 0 }),
      ),
    );
    expect(moves.map(({ status }) => status)).toEqual(repeat(18, 200));

    const tasks = await t.prisma.task.findMany({ where: { projectId } });
    expect(tasks.map(({ status }) => status)).toEqual(repeat(18, 'DONE'));
    expect(tasks.map(({ position }) => position).sort((a, b) => a - b)).toEqual(sequence(18));
    expect(tasks.map(({ version }) => version)).toEqual(repeat(18, 3));
  });

  it('never answers with a server error when a task is deleted while it is edited and moved', async () => {
    const moderator = await t.makeUser('removal-moderator');
    const member = await t.makeUser('removal-member');
    const { projectId, tasksUrl } = await makeBoard('removal', moderator, [member]);
    await t.prisma.task.createMany({
      data: [
        ...sequence(6).map((index) => ({ projectId, title: `doomed ${index}`, position: index })),
        ...sequence(3).map((index) => ({ projectId, title: `kept ${index}`, position: index, status: 'DONE' as const })),
      ],
    });
    const doomed = await t.prisma.task.findMany({ where: { projectId, status: 'TODO' } });

    const outcomes = await Promise.all(
      doomed.map(async ({ id }) => {
        const [removal, edit, move] = await Promise.all([
          t.api().delete(`${tasksUrl}/${id}`).set(t.as(moderator)),
          t.api().patch(`${tasksUrl}/${id}`).set(t.as(member)).send({ version: 1, title: 'late edit' }),
          t.api().patch(`${tasksUrl}/${id}/move`).set(t.as(member)).send({ version: 1, status: 'DONE', position: 0 }),
        ]);
        return [removal.status, edit.status, move.status];
      }),
    );

    for (const [removal, edit, move] of outcomes) {
      expect(removal).toBe(204);
      expect([200, 404, 409]).toContain(edit);
      expect([200, 404, 409]).toContain(move);
    }
    const remaining = await t.prisma.task.findMany({ where: { projectId } });
    expect(remaining.map(({ title }) => title).sort()).toEqual(['kept 0', 'kept 1', 'kept 2']);
    expect(new Set(remaining.map(({ position }) => position)).size).toBe(3);
  });

  it('leaves no task behind when the project is deleted while tasks are being created', async () => {
    const moderator = await t.makeUser('project-removal-moderator');
    const { orgId, projectId, tasksUrl } = await makeBoard('project-removal', moderator, []);

    const responses = await Promise.all([
      ...sequence(10).map((index) => t.api().post(tasksUrl).set(t.as(moderator)).send({ title: `late ${index}` })),
      t.api().delete(`/api/organizations/${orgId}/projects/${projectId}`).set(t.as(moderator)),
    ]);

    const removal = responses.pop();
    expect(removal?.status).toBe(204);
    for (const { status, body } of responses) {
      expect([201, 404]).toContain(status);
      if (status === 404) expect(body.code).toBe('PROJECT_NOT_FOUND');
    }
    expect(await t.prisma.project.count({ where: { id: projectId } })).toBe(0);
    expect(await t.prisma.task.count({ where: { projectId } })).toBe(0);
  });

  it('adds a member once when the same user is added twice at the same time', async () => {
    const moderator = await t.makeUser('duplicate-moderator');
    const candidate = await t.makeUser('duplicate-candidate');
    const orgId = await t.makeOrg('duplicate', [{ user: moderator, role: 'MODERATOR' }]);

    const responses = await Promise.all(
      sequence(2).map(() =>
        t.api().post(`/api/organizations/${orgId}/members`).set(t.as(moderator)).send({ userId: candidate.id }),
      ),
    );

    expect(responses.map(({ status }) => status).sort((a, b) => a - b)).toEqual([201, 409]);
    expect(responses.find(({ status }) => status === 409)?.body).toMatchObject({ code: 'MEMBER_ALREADY_EXISTS' });
    expect(await t.prisma.membership.count({ where: { orgId, userId: candidate.id } })).toBe(1);
  });

  describe('two moderators acting on each other', () => {
    const removeMember = (orgId: string, actor: TestUser, target: TestUser) =>
      t.api().delete(`/api/organizations/${orgId}/members/${target.id}`).set(t.as(actor));

    const demote = (orgId: string, actor: TestUser, target: TestUser) =>
      t.api().patch(`/api/organizations/${orgId}/members/${target.id}`).set(t.as(actor)).send({ role: 'MEMBER' });

    const duels = {
      'removing each other': (orgId: string, first: TestUser, second: TestUser) => [
        removeMember(orgId, first, second),
        removeMember(orgId, second, first),
      ],
      'demoting each other': (orgId: string, first: TestUser, second: TestUser) => [
        demote(orgId, first, second),
        demote(orgId, second, first),
      ],
      'one demoting and the other removing': (orgId: string, first: TestUser, second: TestUser) => [
        demote(orgId, first, second),
        removeMember(orgId, second, first),
      ],
    };

    it.each(Object.entries(duels))('keeps a moderator when they are %s at the same time', async (name, duel) => {
      for (const round of sequence(5)) {
        const first = await t.makeUser(`${name}-${round}-first`);
        const second = await t.makeUser(`${name}-${round}-second`);
        const orgId = await t.makeOrg(`${name}-${round}`, [
          { user: first, role: 'MODERATOR' },
          { user: second, role: 'MODERATOR' },
        ]);

        const responses = await Promise.all(duel(orgId, first, second));

        expect(responses.filter(({ status }) => status < 300)).toHaveLength(1);
        expect(responses.every(({ status }) => status < 500)).toBe(true);
        expect(await t.prisma.membership.count({ where: { orgId, role: 'MODERATOR' } })).toBe(1);
      }
    });
  });
});
