import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/configure-app.js';
import { PrismaService } from '../src/prisma/prisma.service.js';

describe('task routes with PostgreSQL', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  const prefix = `task-http-${randomUUID()}`;

  const makeUser = async (suffix: string) => {
    const user = await prisma.user.create({ data: { email: `${prefix}-${suffix}@example.com`, displayName: `User ${suffix}` } });
    return { id: user.id, token: await jwt.signAsync({ sub: user.id }) };
  };
  type Actor = Awaited<ReturnType<typeof makeUser>>;
  const as = (actor: Actor) => ({ authorization: `Bearer ${actor.token}` });
  const api = () => request(app.getHttpServer());
  const makeProject = async (suffix: string, members: { actor: Actor; role: 'MODERATOR' | 'MEMBER' | 'GUEST' }[]) => {
    const org = await prisma.organization.create({
      data: { name: `${prefix}-${suffix}`, memberships: { create: members.map(({ actor, role }) => ({ userId: actor.id, role })) } },
    });
    const project = await prisma.project.create({ data: { orgId: org.id, name: 'Project' } });
    return { orgId: org.id, projectId: project.id, base: `/api/organizations/${org.id}/projects/${project.id}/tasks` };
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
        await prisma.organization.deleteMany({ where: { name: { startsWith: prefix } } });
        await prisma.user.deleteMany({ where: { email: { startsWith: prefix } } });
      }
    } finally {
      if (app) await app.close();
    }
  });

  it('needs a valid access token on every route', async () => {
    const base = `/api/organizations/${randomUUID()}/projects/${randomUUID()}/tasks`;
    const one = `${base}/${randomUUID()}`;
    await api().get(base).expect(401);
    await api().post(base).send({ title: 'x' }).expect(401);
    await api().get(one).set({ authorization: 'Bearer not-a-token' }).expect(401);
    await api().patch(one).send({ version: 1 }).expect(401);
    await api().patch(`${one}/move`).send({ version: 1, status: 'DONE', position: 0 }).expect(401);
    await api().delete(one).expect(401);
  });

  it('answers 404 ORGANIZATION_NOT_FOUND to a user who is not a member, on every route', async () => {
    const owner = await makeUser('hidden-owner');
    const stranger = await makeUser('hidden-stranger');
    const { orgId, projectId, base } = await makeProject('hidden', [{ actor: owner, role: 'MODERATOR' }]);
    const task = await prisma.task.create({ data: { projectId, title: 'secret', position: 0 } });
    for (const route of [
      () => api().get(base),
      () => api().post(base).send({ title: 'x' }),
      () => api().get(`${base}/${task.id}`),
      () => api().patch(`${base}/${task.id}`).send({ version: 1, title: 'x' }),
      () => api().patch(`${base}/${task.id}/move`).send({ version: 1, status: 'DONE', position: 0 }),
      () => api().delete(`${base}/${task.id}`),
    ]) {
      const response = await route().set(as(stranger)).expect(404);
      expect(response.body).toMatchObject({ statusCode: 404, code: 'ORGANIZATION_NOT_FOUND' });
    }
    expect(await prisma.task.findUniqueOrThrow({ where: { id: task.id } })).toMatchObject({ title: 'secret', status: 'TODO', version: 1 });
    expect(await prisma.task.count({ where: { projectId } })).toBe(1);
    expect(orgId).toBeTruthy();
  });

  it('lets each role do what the permission matrix says and answers 403 INSUFFICIENT_ROLE otherwise', async () => {
    const moderator = await makeUser('roles-moderator');
    const member = await makeUser('roles-member');
    const guest = await makeUser('roles-guest');
    const { projectId, base } = await makeProject('roles', [
      { actor: moderator, role: 'MODERATOR' },
      { actor: member, role: 'MEMBER' },
      { actor: guest, role: 'GUEST' },
    ]);
    const created = await api().post(base).set(as(member)).send({ title: 'by member' }).expect(201);
    const taskId = created.body.id as string;

    for (const actor of [moderator, member, guest]) {
      await api().get(base).set(as(actor)).expect(200);
      await api().get(`${base}/${taskId}`).set(as(actor)).expect(200);
    }
    for (const route of [
      () => api().post(base).send({ title: 'x' }),
      () => api().patch(`${base}/${taskId}`).send({ version: 1, title: 'x' }),
      () => api().patch(`${base}/${taskId}/move`).send({ version: 1, status: 'DONE', position: 0 }),
      () => api().delete(`${base}/${taskId}`),
    ]) {
      const response = await route().set(as(guest)).expect(403);
      expect(response.body).toMatchObject({ statusCode: 403, code: 'INSUFFICIENT_ROLE' });
    }
    expect(await prisma.task.findUniqueOrThrow({ where: { id: taskId } })).toMatchObject({ title: 'by member', status: 'TODO', version: 1 });

    await api().patch(`${base}/${taskId}`).set(as(member)).send({ version: 1, title: 'renamed' }).expect(200);
    await api().patch(`${base}/${taskId}/move`).set(as(moderator)).send({ version: 2, status: 'DONE', position: 0 }).expect(200);
    await api().delete(`${base}/${taskId}`).set(as(member)).expect(204);
    expect(await prisma.task.count({ where: { projectId } })).toBe(0);
  });

  it('rejects invalid input with VALIDATION_ERROR', async () => {
    const moderator = await makeUser('validation');
    const { projectId, base } = await makeProject('validation', [{ actor: moderator, role: 'MODERATOR' }]);
    const task = await prisma.task.create({ data: { projectId, title: 'keep', position: 0 } });
    const one = `${base}/${task.id}`;
    const status = (path: string, method: 'post' | 'patch') => (body: object) => api()[method](path).set(as(moderator)).send(body).expect(400);

    for (const body of [{}, { title: '' }, { title: '   ' }, { title: 'x'.repeat(201) }, { title: 5 }, { title: 'ok', description: 5 }, { title: 'ok', description: 'x'.repeat(5001) }, { title: 'ok', dueDate: 'not-a-date' }, { title: 'ok', assigneeId: 'x' }, { title: 'ok', status: 'ARCHIVED' }, { title: 'ok', version: 1 }, { title: 'ok', position: 0 }]) {
      expect((await status(base, 'post')(body)).body).toMatchObject({ statusCode: 400, code: 'VALIDATION_ERROR' });
    }
    for (const body of [{}, { version: 0 }, { version: 1.5 }, { version: '1' }, { version: 2147483648 }, { version: 1, title: null }, { version: 1, title: '' }, { version: 1, title: 'x'.repeat(201) }, { version: 1, description: 5 }, { version: 1, dueDate: 'tomorrow' }, { version: 1, assigneeId: 'x' }, { version: 1, status: 'DONE' }, { version: 1, position: 3 }, { version: 1, id: randomUUID() }]) {
      expect((await status(one, 'patch')(body)).body).toMatchObject({ code: 'VALIDATION_ERROR' });
    }
    for (const body of [{}, { version: 1, status: 'DONE' }, { version: 1, position: 0 }, { version: 1, status: 'ARCHIVED', position: 0 }, { version: 1, status: 'DONE', position: -1 }, { version: 1, status: 'DONE', position: 1.5 }, { version: 0, status: 'DONE', position: 0 }, { version: 1, status: 'DONE', position: 0, title: 'x' }]) {
      expect((await status(`${one}/move`, 'patch')(body)).body).toMatchObject({ code: 'VALIDATION_ERROR' });
    }
    expect(await prisma.task.findUniqueOrThrow({ where: { id: task.id } })).toMatchObject({ title: 'keep', status: 'TODO', position: 0, version: 1 });
    expect(await prisma.task.count({ where: { projectId } })).toBe(1);
  });

  it('creates tasks, lists them in board order and reads one', async () => {
    const moderator = await makeUser('create');
    const { projectId, base } = await makeProject('create', [{ actor: moderator, role: 'MODERATOR' }]);

    const first = await api().post(base).set(as(moderator)).send({ title: `  first  `, description: 'text', dueDate: '2027-03-01T09:00:00.000Z' }).expect(201);
    expect(first.body).toMatchObject({ projectId, title: 'first', description: 'text', status: 'TODO', dueDate: '2027-03-01T09:00:00.000Z', assigneeId: null, position: 0, version: 1 });
    await api().post(base).set(as(moderator)).send({ title: 'done', status: 'DONE' }).expect(201);
    const second = await api().post(base).set(as(moderator)).send({ title: 'second' }).expect(201);
    expect(second.body).toMatchObject({ status: 'TODO', position: 1, description: null, dueDate: null });

    const listed = await api().get(base).set(as(moderator)).expect(200);
    expect(listed.body.map((task: { title: string }) => task.title)).toEqual(['first', 'second', 'done']);
    expect((await api().get(`${base}/${first.body.id as string}`).set(as(moderator)).expect(200)).body).toMatchObject({ id: first.body.id, title: 'first' });
  });

  it('updates with the version it read, refuses an old version with 409 and clears fields with null', async () => {
    const moderator = await makeUser('update');
    const { base } = await makeProject('update', [{ actor: moderator, role: 'MODERATOR' }]);
    const created = await api().post(base).set(as(moderator)).send({ title: 'one', description: 'text', dueDate: '2027-04-01T00:00:00.000Z' }).expect(201);
    const url = `${base}/${created.body.id as string}`;

    const renamed = await api().patch(url).set(as(moderator)).send({ version: 1, title: ' two ' }).expect(200);
    expect(renamed.body).toMatchObject({ title: 'two', description: 'text', version: 2 });

    const stale = await api().patch(url).set(as(moderator)).send({ version: 1, title: 'three' }).expect(409);
    expect(stale.body).toMatchObject({ statusCode: 409, code: 'TASK_VERSION_CONFLICT' });
    expect((await api().get(url).set(as(moderator)).expect(200)).body).toMatchObject({ title: 'two', version: 2 });

    const cleared = await api().patch(url).set(as(moderator)).send({ version: 2, description: null, dueDate: null }).expect(200);
    expect(cleared.body).toMatchObject({ title: 'two', description: null, dueDate: null, version: 3 });
    expect((await api().patch(`${base}/${randomUUID()}`).set(as(moderator)).send({ version: 1, title: 'x' }).expect(404)).body.code).toBe('TASK_NOT_FOUND');
  });

  it('assigns a member, refuses someone who is not a member and clears the assignee with null', async () => {
    const moderator = await makeUser('assign-moderator');
    const member = await makeUser('assign-member');
    const stranger = await makeUser('assign-stranger');
    const { base } = await makeProject('assign', [{ actor: moderator, role: 'MODERATOR' }, { actor: member, role: 'MEMBER' }]);

    expect((await api().post(base).set(as(moderator)).send({ title: 'x', assigneeId: stranger.id }).expect(400)).body.code).toBe('ASSIGNEE_NOT_MEMBER');
    const created = await api().post(base).set(as(moderator)).send({ title: 'x', assigneeId: member.id }).expect(201);
    expect(created.body).toMatchObject({ assigneeId: member.id });
    const url = `${base}/${created.body.id as string}`;

    expect((await api().patch(url).set(as(moderator)).send({ version: 1, assigneeId: stranger.id }).expect(400)).body.code).toBe('ASSIGNEE_NOT_MEMBER');
    expect((await api().patch(url).set(as(moderator)).send({ version: 1, assigneeId: null }).expect(200)).body).toMatchObject({ assigneeId: null, version: 2 });
  });

  it('moves a task to another column and place, renumbers the others and refuses an old version', async () => {
    const moderator = await makeUser('move');
    const { base } = await makeProject('move', [{ actor: moderator, role: 'MODERATOR' }]);
    const make = async (title: string, status?: string) => (await api().post(base).set(as(moderator)).send({ title, status }).expect(201)).body as { id: string; version: number };
    const a = await make('a');
    const b = await make('b');
    await make('x', 'IN_PROGRESS');

    const moved = await api().patch(`${base}/${a.id}/move`).set(as(moderator)).send({ version: 1, status: 'IN_PROGRESS', position: 0 }).expect(200);
    expect(moved.body).toMatchObject({ id: a.id, status: 'IN_PROGRESS', position: 0, version: 2 });
    const stale = await api().patch(`${base}/${a.id}/move`).set(as(moderator)).send({ version: 1, status: 'DONE', position: 0 }).expect(409);
    expect(stale.body.code).toBe('TASK_VERSION_CONFLICT');

    const listed = await api().get(base).set(as(moderator)).expect(200);
    expect(listed.body.map((task: { title: string; status: string; position: number }) => `${task.status}:${task.title}:${task.position}`)).toEqual(['TODO:b:1', 'IN_PROGRESS:a:0', 'IN_PROGRESS:x:1']);
    expect(b.version).toBe(1);
    expect((await api().patch(`${base}/${randomUUID()}/move`).set(as(moderator)).send({ version: 1, status: 'DONE', position: 0 }).expect(404)).body.code).toBe('TASK_NOT_FOUND');
  });

  it('never reaches a task through another project or organization', async () => {
    const alice = await makeUser('iso-alice');
    const bob = await makeUser('iso-bob');
    const mine = await makeProject('iso-a', [{ actor: alice, role: 'MODERATOR' }]);
    const other = await makeProject('iso-b', [{ actor: bob, role: 'MODERATOR' }]);
    const sibling = await prisma.project.create({ data: { orgId: mine.orgId, name: 'Sibling' } });
    const foreign = await prisma.task.create({ data: { projectId: other.projectId, title: 'b1', position: 0 } });
    const inSibling = await prisma.task.create({ data: { projectId: sibling.id, title: 's1', position: 0 } });

    const projectGone = [
      () => api().get(`/api/organizations/${mine.orgId}/projects/${other.projectId}/tasks`),
      () => api().post(`/api/organizations/${mine.orgId}/projects/${other.projectId}/tasks`).send({ title: 'x' }),
      () => api().patch(`/api/organizations/${mine.orgId}/projects/${other.projectId}/tasks/${foreign.id}/move`).send({ version: 1, status: 'DONE', position: 0 }),
    ];
    for (const route of projectGone) {
      expect((await route().set(as(alice)).expect(404)).body).toMatchObject({ code: 'PROJECT_NOT_FOUND' });
    }
    for (const [taskId] of [[foreign.id], [inSibling.id]]) {
      const url = `${mine.base}/${taskId as string}`;
      for (const route of [() => api().get(url), () => api().patch(url).send({ version: 1, title: 'hacked' }), () => api().delete(url)]) {
        expect((await route().set(as(alice)).expect(404)).body).toMatchObject({ code: 'TASK_NOT_FOUND' });
      }
    }
    await api().get(`${other.base}/${foreign.id}`).set(as(alice)).expect(404);
    expect(await prisma.task.findUniqueOrThrow({ where: { id: foreign.id } })).toMatchObject({ title: 'b1', version: 1 });
    expect(await prisma.task.findUniqueOrThrow({ where: { id: inSibling.id } })).toMatchObject({ title: 's1', version: 1 });
    expect(await prisma.task.count({ where: { projectId: other.projectId } })).toBe(1);
  });

  it('deletes a task with 204 and answers 404 TASK_NOT_FOUND the second time', async () => {
    const moderator = await makeUser('delete');
    const { projectId, base } = await makeProject('delete', [{ actor: moderator, role: 'MODERATOR' }]);
    const created = await api().post(base).set(as(moderator)).send({ title: 'bye' }).expect(201);
    const url = `${base}/${created.body.id as string}`;

    await api().delete(url).set(as(moderator)).expect(204);

    expect(await prisma.task.count({ where: { projectId } })).toBe(0);
    expect((await api().delete(url).set(as(moderator)).expect(404)).body.code).toBe('TASK_NOT_FOUND');
    await api().get(url).set(as(moderator)).expect(404);
  });
});
