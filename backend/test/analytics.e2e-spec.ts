import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/configure-app.js';
import { PrismaService } from '../src/prisma/prisma.service.js';

describe('activity log with PostgreSQL', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  const prefix = `activity-${randomUUID()}`;

  const makeUser = async (suffix: string) => {
    const user = await prisma.user.create({ data: { email: `${prefix}-${suffix}@example.com`, displayName: `User ${suffix}` } });
    return { id: user.id, token: await jwt.signAsync({ sub: user.id }) };
  };
  type Actor = Awaited<ReturnType<typeof makeUser>>;
  const as = (actor: Actor) => ({ authorization: `Bearer ${actor.token}` });
  const api = () => request(app.getHttpServer());
  // The log is written after the response, so the rows can appear a moment later.
  const logOf = async (orgId: string, count: number) => {
    let rows: Awaited<ReturnType<typeof readLog>> = [];
    await vi.waitFor(async () => {
      rows = await readLog(orgId);
      expect(rows).toHaveLength(count);
    });
    return rows;
  };
  const readLog = (orgId: string) => prisma.activityLog.findMany({ where: { orgId }, orderBy: { createdAt: 'asc' } });
  const summary = (rows: Awaited<ReturnType<typeof readLog>>) => rows.map((row) => `${row.entityType}.${row.action}`);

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
        const orgs = await prisma.organization.findMany({ where: { name: { startsWith: prefix } }, select: { id: true } });
        await prisma.organization.deleteMany({ where: { name: { startsWith: prefix } } });
        await prisma.activityLog.deleteMany({ where: { orgId: { in: orgs.map((org) => org.id) } } });
        await prisma.user.deleteMany({ where: { email: { startsWith: prefix } } });
      }
    } finally {
      if (app) await app.close();
    }
  });

  it('records who did what, in which organization and to which entity, for the actions made through the API', async () => {
    const owner = await makeUser('owner');
    const member = await makeUser('member');
    const org = (await api().post('/api/organizations').set(as(owner)).send({ name: `${prefix}-flow` }).expect(201)).body as { id: string };
    await api().post(`/api/organizations/${org.id}/members`).set(as(owner)).send({ userId: member.id }).expect(201);
    const project = (await api().post(`/api/organizations/${org.id}/projects`).set(as(member)).send({ name: 'Project' }).expect(201)).body as { id: string };
    const tasks = `/api/organizations/${org.id}/projects/${project.id}/tasks`;
    const task = (await api().post(tasks).set(as(member)).send({ title: 'Task', assigneeId: owner.id }).expect(201)).body as { id: string; version: number };
    await api().patch(`${tasks}/${task.id}/move`).set(as(owner)).send({ version: 1, status: 'DONE', position: 0 }).expect(200);
    await api().delete(`${tasks}/${task.id}`).set(as(member)).expect(204);

    const rows = await logOf(org.id, 7);

    expect(summary(rows)).toEqual(expect.arrayContaining([
      'organization.created', 'member.added', 'project.created', 'task.created', 'task.assigned', 'task.moved', 'task.deleted',
    ]));
    const by = (entityType: string, action: string) => rows.find((row) => row.entityType === entityType && row.action === action);
    expect(by('organization', 'created')).toMatchObject({ userId: owner.id, orgId: org.id, entityId: org.id, details: null });
    expect(by('member', 'added')).toMatchObject({ userId: owner.id, entityId: null, subjectId: member.id });
    expect(by('project', 'created')).toMatchObject({ userId: member.id, entityId: project.id });
    expect(by('task', 'assigned')).toMatchObject({ userId: member.id, entityId: task.id, subjectId: owner.id, details: { projectId: project.id } });
    expect(by('task', 'moved')).toMatchObject({ userId: owner.id, entityId: task.id, details: { from: 'TODO', to: 'DONE' } });
    expect(by('task', 'deleted')).toMatchObject({ userId: member.id, entityId: task.id });
    for (const row of rows) expect(row.createdAt).toBeInstanceOf(Date);
  });

  it('logs nothing for a request that fails', async () => {
    const owner = await makeUser('failed');
    const stranger = await makeUser('stranger');
    const org = (await api().post('/api/organizations').set(as(owner)).send({ name: `${prefix}-failed` }).expect(201)).body as { id: string };
    await logOf(org.id, 1);

    await api().post(`/api/organizations/${org.id}/projects`).set(as(stranger)).send({ name: 'x' }).expect(404);
    await api().post(`/api/organizations/${org.id}/projects`).set(as(owner)).send({ name: '' }).expect(400);
    await api().post(`/api/organizations/${org.id}/members`).set(as(owner)).send({ userId: randomUUID() }).expect(404);
    await new Promise((resolve) => setTimeout(resolve, 300));

    expect(summary(await readLog(org.id))).toEqual(['organization.created']);
  });

  it('keeps the history of an organization after it is deleted, and of a user after the user is deleted', async () => {
    const owner = await makeUser('leaver');
    const org = (await api().post('/api/organizations').set(as(owner)).send({ name: `${prefix}-gone` }).expect(201)).body as { id: string };
    await api().delete(`/api/organizations/${org.id}`).set(as(owner)).expect(204);
    const rows = await logOf(org.id, 2);
    expect(summary(rows)).toEqual(['organization.created', 'organization.deleted']);

    await prisma.user.delete({ where: { id: owner.id } });

    const after = await readLog(org.id);
    expect(after).toHaveLength(2);
    for (const row of after) expect(row.userId).toBeNull();
  });
});
