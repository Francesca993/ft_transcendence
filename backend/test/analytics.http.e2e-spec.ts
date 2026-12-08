import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/configure-app.js';
import { PrismaService } from '../src/prisma/prisma.service.js';

describe('analytics routes with PostgreSQL', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  const prefix = `analytics-http-${randomUUID()}`;
  const orgIds: string[] = [];

  const makeUser = async (suffix: string) => {
    const user = await prisma.user.create({ data: { email: `${prefix}-${suffix}@example.com`, displayName: `User ${suffix}` } });
    return { id: user.id, token: await jwt.signAsync({ sub: user.id }) };
  };
  type Actor = Awaited<ReturnType<typeof makeUser>>;
  const as = (actor: Actor) => ({ authorization: `Bearer ${actor.token}` });
  const api = () => request(app.getHttpServer());
  const makeOrg = async (suffix: string, members: { actor: Actor; role: 'MODERATOR' | 'MEMBER' | 'GUEST' }[]) => {
    const org = await prisma.organization.create({
      data: { name: `${prefix}-${suffix}`, memberships: { create: members.map(({ actor, role }) => ({ userId: actor.id, role })) } },
    });
    orgIds.push(org.id);
    return { orgId: org.id, url: `/api/organizations/${org.id}/analytics/activity` };
  };

  beforeAll(async () => {
    const url = process.env.TEST_DATABASE_URL;
    if (!url || !new URL(url).pathname.endsWith('_test')) {
      throw new Error('TEST_DATABASE_URL must point to a dedicated database whose name ends in _test');
    }
    process.env.DATABASE_URL = url;
    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = module.createNestApplication();
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService, { strict: false });
  });

  afterAll(async () => {
    try {
      if (prisma) {
        await prisma.activityLog.deleteMany({ where: { orgId: { in: orgIds } } });
        await prisma.organization.deleteMany({ where: { name: { startsWith: prefix } } });
        await prisma.user.deleteMany({ where: { email: { startsWith: prefix } } });
      }
    } finally {
      if (app) await app.close();
    }
  });

  it('needs a valid access token', async () => {
    const url = `/api/organizations/${randomUUID()}/analytics/activity`;
    await api().get(url).expect(401);
    await api().get(url).set({ authorization: 'Bearer not-a-token' }).expect(401);
  });

  it('answers 404 ORGANIZATION_NOT_FOUND to a user who is not a member and shows nothing of the organization', async () => {
    const owner = await makeUser('hidden-owner');
    const stranger = await makeUser('hidden-stranger');
    const { orgId, url } = await makeOrg('hidden', [{ actor: owner, role: 'MODERATOR' }]);
    await prisma.activityLog.create({ data: { orgId, userId: owner.id, entityType: 'task', action: 'created', entityId: randomUUID() } });

    const response = await api().get(url).set(as(stranger)).expect(404);

    expect(response.body).toMatchObject({ statusCode: 404, code: 'ORGANIZATION_NOT_FOUND' });
  });

  it('lets moderators and members read the report and answers 403 INSUFFICIENT_ROLE to a guest', async () => {
    const moderator = await makeUser('roles-moderator');
    const member = await makeUser('roles-member');
    const guest = await makeUser('roles-guest');
    const { url } = await makeOrg('roles', [
      { actor: moderator, role: 'MODERATOR' },
      { actor: member, role: 'MEMBER' },
      { actor: guest, role: 'GUEST' },
    ]);

    for (const actor of [moderator, member]) {
      const response = await api().get(url).set(as(actor)).expect(200);
      expect(Object.keys(response.body as object).sort()).toEqual(['byDay', 'byUser', 'from', 'timeZone', 'to', 'totals', 'unassigned']);
    }
    const refused = await api().get(url).set(as(guest)).expect(403);
    expect(refused.body).toMatchObject({ statusCode: 403, code: 'INSUFFICIENT_ROLE' });
  });

  it('reports what the real routes did for a task moved back and forth and then deleted', async () => {
    const worker = await makeUser('flow');
    const created = await api().post('/api/organizations').set(as(worker)).send({ name: `${prefix}-flow` }).expect(201);
    const orgId = created.body.id as string;
    orgIds.push(orgId);
    const project = await api().post(`/api/organizations/${orgId}/projects`).set(as(worker)).send({ name: 'Project' }).expect(201);
    const tasks = `/api/organizations/${orgId}/projects/${project.body.id as string}/tasks`;
    const task = await api().post(tasks).set(as(worker)).send({ title: 'Ship it', assigneeId: worker.id }).expect(201);
    const started = await api().patch(`${tasks}/${task.body.id as string}/move`).set(as(worker)).send({ version: 1, status: 'IN_PROGRESS', position: 0 }).expect(200);
    const done = await api().patch(`${tasks}/${task.body.id as string}/move`).set(as(worker)).send({ version: started.body.version, status: 'DONE', position: 0 }).expect(200);
    await api().patch(`${tasks}/${task.body.id as string}/move`).set(as(worker)).send({ version: done.body.version, status: 'DONE', position: 0 }).expect(200);
    await api().post(`${tasks}/${task.body.id as string}/comments`).set(as(worker)).send({ text: 'done' }).expect(201);

    const reportAfter = async (activities: number) => {
      let report: request.Response | undefined;
      await vi.waitFor(async () => {
        report = await api().get(`/api/organizations/${orgId}/analytics/activity`).set(as(worker)).expect(200);
        expect(report.body.totals.activities).toBe(activities);
      });
      return report!.body;
    };
    const counts = { tasksCreated: 1, tasksTodo: 0, tasksStarted: 0, tasksCompleted: 1, commentsCreated: 1 };

    const report = await reportAfter(8);
    expect(report.totals).toEqual({ activities: 8, ...counts });
    expect(report.byUser).toEqual([{ userId: worker.id, displayName: 'User flow', activities: 8, ...counts }]);
    expect(report.unassigned).toEqual({ tasksTodo: 0, tasksStarted: 0, tasksCompleted: 0 });
    expect(report.byDay.at(-1)).toMatchObject({ activities: 8, tasksCompleted: 1 });

    let version = done.body.version + 1;
    for (const status of ['TODO', 'DONE', 'IN_PROGRESS']) {
      await api().patch(`${tasks}/${task.body.id as string}/move`).set(as(worker)).send({ version: version++, status, position: 0 }).expect(200);
    }
    expect((await reportAfter(11)).totals).toEqual({ activities: 11, ...counts, tasksStarted: 1, tasksCompleted: 0 });

    await api().delete(`${tasks}/${task.body.id as string}`).set(as(worker)).expect(204);
    expect((await reportAfter(12)).totals).toEqual({ activities: 12, tasksCreated: 0, tasksTodo: 0, tasksStarted: 0, tasksCompleted: 0, commentsCreated: 0 });
  });

  it('rejects invalid, repeated or unknown parameters and an impossible period with a stable code', async () => {
    const member = await makeUser('validation');
    const { url } = await makeOrg('validation', [{ actor: member, role: 'MEMBER' }]);
    const code = async (query: string, status: number) =>
      ((await api().get(`${url}?${query}`).set(as(member)).expect(status)).body as { code: string }).code;

    for (const query of ['from=yesterday', 'to=not-a-date', 'timeZone=a&timeZone=b', `timeZone=${'x'.repeat(65)}`, 'orgId=other', 'interval=week']) {
      expect(await code(query, 400)).toBe('VALIDATION_ERROR');
    }
    expect(await code('timeZone=Nowhere/City', 400)).toBe('INVALID_TIME_ZONE');
    expect(await code('from=2026-03-10T00:00:00Z&to=2026-03-09T00:00:00Z', 400)).toBe('INVALID_RANGE');
    expect(await code('from=2024-01-01T00:00:00Z&to=2026-01-01T00:00:00Z', 400)).toBe('INVALID_RANGE');
  });
});
