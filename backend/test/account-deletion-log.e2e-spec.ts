import 'reflect-metadata';
import { ActivityLogService } from '../src/analytics/activity-log.service.js';
import { type TestApp, type TestUser, startApp } from './support/http-app.js';

describe('the activity log after an account is deleted', () => {
  let t: TestApp;
  let orgId: string;
  let owner: TestUser;
  let leaver: TestUser;

  const rows = () => t.prisma.activityLog.findMany({ where: { orgId } });

  const rowsMentioning = async (userId: string) => {
    const [found] = await t.prisma.$queryRaw<{ count: number }[]>`
      SELECT count(*)::int AS count FROM "ActivityLog" a WHERE a."orgId" = ${orgId} AND a::text LIKE ${`%${userId}%`}`;
    return found?.count;
  };

  const countOf = async (action: string) => (await rows()).filter((row) => `${row.entityType}.${row.action}` === action).length;

  // The account acts, is added, is assigned by creation, update and import, and is removed.
  beforeAll(async () => {
    t = await startApp('log-privacy');
    owner = await t.makeUser('owner');
    leaver = await t.makeUser('leaver');

    const created = await t.api().post('/api/organizations').set(t.as(owner)).send({ name: 'Log privacy' }).expect(201);
    orgId = created.body.id as string;
    const org = `/api/organizations/${orgId}`;
    await t.api().post(`${org}/members`).set(t.as(owner)).send({ userId: leaver.id }).expect(201);
    const project = await t.api().post(`${org}/projects`).set(t.as(owner)).send({ name: 'Board' }).expect(201);
    const tasks = `${org}/projects/${project.body.id as string}/tasks`;
    await t.api().post(tasks).set(t.as(leaver)).send({ title: 'by the leaver' }).expect(201);
    await t.api().post(tasks).set(t.as(owner)).send({ title: 'assigned at creation', assigneeId: leaver.id }).expect(201);
    const later = await t.api().post(tasks).set(t.as(owner)).send({ title: 'assigned later' }).expect(201);
    await t.api().patch(`${tasks}/${later.body.id as string}`).set(t.as(owner)).send({ version: 1, assigneeId: leaver.id }).expect(200);
    const file = JSON.stringify({ projects: [{ name: 'Imported', tasks: [{ title: 'imported', assigneeId: leaver.id }] }] });
    await t.api().post(`${org}/import`).set(t.as(owner)).attach('file', Buffer.from(file), 'projects.json').expect(201);
    await t.api().delete(`${org}/members/${leaver.id}`).set(t.as(owner)).expect(204);

    await vi.waitFor(async () => {
      expect(await countOf('task.assigned')).toBe(3);
      expect(await countOf('member.removed')).toBe(1);
      expect(await countOf('task.created')).toBe(4);
    });
  });

  afterAll(async () => {
    if (t) await t.prisma.activityLog.deleteMany({ where: { orgId } });
    await t?.close();
  });

  it('keeps every row and no trace of the deleted account', async () => {
    const before = (await rows()).length;
    expect(await rowsMentioning(leaver.id)).toBeGreaterThanOrEqual(6);
    const ownerRows = await rowsMentioning(owner.id);

    await t.api().delete('/api/users/me').set(t.as(leaver)).expect(204);

    expect(await rowsMentioning(leaver.id)).toBe(0);
    expect(await rows()).toHaveLength(before);
    expect(await rowsMentioning(owner.id)).toBe(ownerRows);
  });

  // The log is written after the response, so an event can arrive once the account is already gone.
  it('refuses a row that would bring the id back', async () => {
    const log = t.app.get(ActivityLogService);

    await expect(log.record({ name: 'member.removed', payload: { actorId: owner.id, orgId, userId: leaver.id } })).rejects.toThrow();

    expect(await rowsMentioning(leaver.id)).toBe(0);
  });
});
