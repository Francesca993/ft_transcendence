import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { PrismaService } from '../src/prisma/prisma.service.js';

describe('project and task HTTP APIs with PostgreSQL', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let owner: string;
  let member: string;
  let guest: string;
  let outsider: string;
  let orgId: string;
  let base: string;
  const prefix = `workspace-${randomUUID()}`;
  const tokens = new Map<string, string>();
  const orgIds: string[] = [];

  beforeAll(async () => {
    const url = process.env.TEST_DATABASE_URL;
    if (!url || !new URL(url).pathname.endsWith('_test')) {
      throw new Error('TEST_DATABASE_URL must point to a dedicated database whose name ends in _test');
    }
    process.env.DATABASE_URL = url;
    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = module.createNestApplication();
    app.setGlobalPrefix('api');
    await app.init();
    prisma = app.get(PrismaService);
  });

  async function makeUser() {
    const user = await prisma.user.create({ data: {
      email: `${prefix}-${randomUUID()}@example.com`, displayName: 'Workspace User',
    } });
    tokens.set(user.id, await app.get(JwtService).signAsync({ sub: user.id }));
    return user.id;
  }

  const api = (actor: string = owner) => ({
    get: (path: string) => request(app.getHttpServer()).get(path).set('Authorization', `Bearer ${tokens.get(actor)}`),
    post: (path: string, body: object) => request(app.getHttpServer()).post(path).set('Authorization', `Bearer ${tokens.get(actor)}`).send(body),
    patch: (path: string, body: object) => request(app.getHttpServer()).patch(path).set('Authorization', `Bearer ${tokens.get(actor)}`).send(body),
    delete: (path: string) => request(app.getHttpServer()).delete(path).set('Authorization', `Bearer ${tokens.get(actor)}`),
  });

  beforeEach(async () => {
    [owner, member, guest, outsider] = await Promise.all([makeUser(), makeUser(), makeUser(), makeUser()]);
    const org = await prisma.organization.create({ data: {
      name: prefix, memberships: { create: { userId: owner, role: 'MODERATOR' } },
    } });
    orgId = org.id;
    orgIds.push(orgId);
    base = `/api/organizations/${orgId}`;
    await prisma.membership.createMany({ data: [
      { orgId, userId: member, role: 'MEMBER' }, { orgId, userId: guest, role: 'GUEST' },
    ] });
  });

  afterEach(async () => {
    if (!prisma) return;
    await prisma.organization.deleteMany({ where: { id: { in: orgIds } } });
    await prisma.user.deleteMany({ where: { email: { startsWith: prefix } } });
    orgIds.length = 0;
    tokens.clear();
  });

  afterAll(async () => { if (app) await app.close(); });

  async function project() {
    return (await api().post(`${base}/projects`, { name: ' Project ', description: 'Description' }).expect(201)).body;
  }
  async function task(projectId: string, extra: object = {}) {
    return (await api(member).post(`${base}/projects/${projectId}/tasks`, { title: ' Task ', ...extra }).expect(201)).body;
  }

  it('persists project CRUD and permits member writes and guest reads', async () => {
    const p = await project();
    expect(p).toMatchObject({ orgId, name: 'Project', description: 'Description' });
    const created = await api(member).post(`${base}/projects`, { name: 'Member project' }).expect(201);
    expect(created.body.description).toBeNull();
    expect((await api(guest).get(`${base}/projects`).expect(200)).body).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: p.id }), expect.objectContaining({ id: created.body.id }),
    ]));
    await api(member).patch(`${base}/projects/${p.id}`, { description: null }).expect(200);
    expect(await prisma.project.findUniqueOrThrow({ where: { id: p.id } })).toMatchObject({ name: 'Project', description: null });
    expect((await api(guest).get(`${base}/projects/${p.id}`).expect(200)).body.description).toBeNull();
    await api(member).delete(`${base}/projects/${p.id}`).expect(403);
    await api().delete(`${base}/projects/${p.id}`).expect(204);
    await api().get(`${base}/projects/${p.id}`).expect(404);
  });

  it('denies guest project writes and hides projects from nonmembers', async () => {
    const p = await project();
    await api(guest).post(`${base}/projects`, { name: 'Denied' }).expect(403);
    await api(guest).patch(`${base}/projects/${p.id}`, { name: 'Denied' }).expect(403);
    await api(guest).delete(`${base}/projects/${p.id}`).expect(403);
    await api(outsider).get(`${base}/projects`).expect(404);
    await api(outsider).get(`${base}/projects/${p.id}`).expect(404);
  });

  it.each([{ name: '' }, { name: ' ' }, { name: null }, { name: 1 }, { name: 'x'.repeat(81) },
    { name: 'Valid', description: 'x'.repeat(2001) }, { name: 'Valid', orgId: randomUUID() }])(
    'validates project creation and updates: %j', async (body) => {
      const p = await project();
      await api().post(`${base}/projects`, body).expect(400);
      await api().patch(`${base}/projects/${p.id}`, body).expect(400);
      expect(await prisma.project.findUniqueOrThrow({ where: { id: p.id } })).toMatchObject({ name: 'Project' });
    },
  );

  it('never accesses a project or its tasks through another organization', async () => {
    const p = await project();
    const t = await task(p.id);
    const other = await prisma.organization.create({ data: {
      name: `${prefix}-other`, memberships: { create: { userId: owner, role: 'MODERATOR' } },
    } });
    orgIds.push(other.id);
    const wrong = `/api/organizations/${other.id}/projects/${p.id}`;
    await api().get(wrong).expect(404);
    await api().patch(wrong, { name: 'Injected' }).expect(404);
    await api().delete(wrong).expect(404);
    await api().get(`${wrong}/tasks`).expect(404);
    await api().get(`${wrong}/tasks/${t.id}`).expect(404);
    await api().patch(`${wrong}/tasks/${t.id}`, { version: 1, title: 'Injected' }).expect(404);
    await api().delete(`${wrong}/tasks/${t.id}`).expect(404);
    expect(await prisma.task.findUniqueOrThrow({ where: { id: t.id } })).toMatchObject({ title: 'Task', version: 1 });
  });

  it('creates, reads, updates, clears optional fields and deletes tasks', async () => {
    const p = await project();
    const t = await task(p.id, { assigneeId: member, description: 'Details', dueDate: '2030-01-02T00:00:00.000Z' });
    const path = `${base}/projects/${p.id}/tasks/${t.id}`;
    expect(t).toMatchObject({ title: 'Task', projectId: p.id, status: 'TODO', version: 1, position: 0, assigneeId: member });
    expect((await api(guest).get(path).expect(200)).body).toMatchObject({ id: t.id });
    const updated = await api(member).patch(path, { version: 1, title: ' Updated ', description: null, dueDate: null, assigneeId: null }).expect(200);
    expect(updated.body).toMatchObject({ title: 'Updated', description: null, dueDate: null, assigneeId: null, version: 2 });
    expect(await prisma.task.findUniqueOrThrow({ where: { id: t.id } })).toMatchObject({ title: 'Updated', version: 2, status: 'TODO' });
    await api(member).delete(path).expect(204);
    await api().get(path).expect(404);
    expect(await prisma.task.findUnique({ where: { id: t.id } })).toBeNull();
  });

  it('rejects stale versions and allows exactly one concurrent update', async () => {
    const p = await project();
    const t = await task(p.id);
    const path = `${base}/projects/${p.id}/tasks/${t.id}`;
    const responses = await Promise.all([
      api(member).patch(path, { version: 1, title: 'First' }),
      api().patch(path, { version: 1, title: 'Second' }),
    ]);
    expect(responses.map(r => r.status).sort((a, b) => a - b)).toEqual([200, 409]);
    expect(responses.find(r => r.status === 409)?.body.code).toBe('TASK_VERSION_CONFLICT');
    expect(await prisma.task.findUniqueOrThrow({ where: { id: t.id } })).toMatchObject({ version: 2 });
    await api().patch(`${path}/move`, { version: 1, status: 'DONE', position: 0 }).expect(409);
  });

  it('serializes concurrent creation positions and moves tasks in board order', async () => {
    const p = await project();
    const path = `${base}/projects/${p.id}/tasks`;
    const created = await Promise.all([api().post(path, { title: 'First' }), api().post(path, { title: 'Second' })]);
    expect(created.map(r => r.status)).toEqual([201, 201]);
    expect(created.map(r => r.body.position).sort((a, b) => a - b)).toEqual([0, 1]);
    const ordered = created.map(r => r.body).sort((a, b) => a.position - b.position);
    await api().patch(`${path}/${ordered[1].id}/move`, { version: 1, status: 'TODO', position: 0 }).expect(200);
    expect((await api(guest).get(path).expect(200)).body.map((t: { id: string }) => t.id))
      .toEqual([ordered[1].id, ordered[0].id]);
    await api().patch(`${path}/${ordered[1].id}/move`, { version: 2, status: 'DONE', position: 999 }).expect(200);
    expect(await prisma.task.findUniqueOrThrow({ where: { id: ordered[1].id } })).toMatchObject({ status: 'DONE', position: 0, version: 3 });
  });

  it('rejects assignees outside the organization without changing a task', async () => {
    const p = await project();
    const path = `${base}/projects/${p.id}/tasks`;
    expect((await api().post(path, { title: 'Denied', assigneeId: outsider }).expect(400)).body.code).toBe('ASSIGNEE_NOT_MEMBER');
    const t = await task(p.id, { assigneeId: member });
    await api().patch(`${path}/${t.id}`, { version: 1, assigneeId: outsider }).expect(400);
    expect(await prisma.task.findUniqueOrThrow({ where: { id: t.id } })).toMatchObject({ assigneeId: member, version: 1 });
  });

  it('denies guest task writes, hides tasks from outsiders and isolates projects', async () => {
    const p = await project();
    const t = await task(p.id);
    const path = `${base}/projects/${p.id}/tasks`;
    await api(guest).post(path, { title: 'Denied' }).expect(403);
    await api(guest).patch(`${path}/${t.id}`, { version: 1, title: 'Denied' }).expect(403);
    await api(guest).patch(`${path}/${t.id}/move`, { version: 1, status: 'DONE', position: 0 }).expect(403);
    await api(guest).delete(`${path}/${t.id}`).expect(403);
    await api(outsider).get(path).expect(404);
    const other = await project();
    await api().get(`${base}/projects/${other.id}/tasks/${t.id}`).expect(404);
  });

  it.each([{ title: '' }, { title: ' ' }, { title: null }, { title: 42 }, { title: 'x'.repeat(201) },
    { title: 'Valid', description: 'x'.repeat(5001) }, { title: 'Valid', dueDate: 'invalid' },
    { title: 'Valid', assigneeId: 'invalid' }, { title: 'Valid', projectId: randomUUID() }])(
    'validates task creation and updates: %j', async (body) => {
      const p = await project();
      const t = await task(p.id);
      const path = `${base}/projects/${p.id}/tasks`;
      await api().post(path, body).expect(400);
      await api().patch(`${path}/${t.id}`, { version: 1, ...body }).expect(400);
      expect(await prisma.task.findUniqueOrThrow({ where: { id: t.id } })).toMatchObject({ title: 'Task', version: 1 });
    },
  );

  it('validates task versions, status and positions', async () => {
    const p = await project();
    const t = await task(p.id);
    const path = `${base}/projects/${p.id}/tasks/${t.id}`;
    for (const version of [0, -1, 1.5, '1', null, 2147483648]) {
      await api().patch(path, { version, title: 'Denied' }).expect(400);
    }
    await api().patch(path, { title: 'Missing version' }).expect(400);
    await api().patch(path, { version: 1, status: 'DONE' }).expect(400);
    for (const body of [{ status: 'INVALID', position: 0 }, { status: 'DONE', position: -1 }, { status: 'TODO', position: 1.5 }]) {
      await api().patch(`${path}/move`, { version: 1, ...body }).expect(400);
    }
  });

  it('cascades project deletion to its tasks while retaining users', async () => {
    const p = await project();
    const t = await task(p.id);
    await api().delete(`${base}/projects/${p.id}`).expect(204);
    expect(await prisma.project.findUnique({ where: { id: p.id } })).toBeNull();
    expect(await prisma.task.findUnique({ where: { id: t.id } })).toBeNull();
    expect(await prisma.user.findUnique({ where: { id: member } })).not.toBeNull();
  });

  it('protects project and task routes without a JWT', async () => {
    const p = await project();
    const t = await task(p.id);
    const taskPath = `${base}/projects/${p.id}/tasks/${t.id}`;
    const collection = `${base}/projects/${p.id}/tasks`;
    for (const path of [`${base}/projects`, `${base}/projects/${p.id}`, collection, taskPath]) {
      await request(app.getHttpServer()).get(path).expect(401);
    }
    for (const path of [`${base}/projects`, collection]) {
      await request(app.getHttpServer()).post(path).send({}).expect(401);
    }
    for (const path of [`${base}/projects/${p.id}`, taskPath, `${taskPath}/move`]) {
      await request(app.getHttpServer()).patch(path).send({}).expect(401);
    }
    for (const path of [`${base}/projects/${p.id}`, taskPath]) {
      await request(app.getHttpServer()).delete(path).expect(401);
    }
  });
});
