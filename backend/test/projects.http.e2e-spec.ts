import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/configure-app.js';
import { PrismaService } from '../src/prisma/prisma.service.js';

describe('project routes with PostgreSQL', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  const prefix = `proj-http-${randomUUID()}`;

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
    return org.id;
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
    const base = `/api/organizations/${randomUUID()}/projects`;
    await api().get(base).expect(401);
    await api().post(base).send({ name: 'x' }).expect(401);
    await api().get(`${base}/${randomUUID()}`).set({ authorization: 'Bearer not-a-token' }).expect(401);
    await api().patch(`${base}/${randomUUID()}`).send({ name: 'x' }).expect(401);
    await api().delete(`${base}/${randomUUID()}`).expect(401);
  });

  it('answers 404 ORGANIZATION_NOT_FOUND to a user who is not a member, on every route', async () => {
    const owner = await makeUser('hidden-owner');
    const stranger = await makeUser('hidden-stranger');
    const orgId = await makeOrg('hidden', [{ actor: owner, role: 'MODERATOR' }]);
    const project = await prisma.project.create({ data: { orgId, name: 'secret' } });
    const base = `/api/organizations/${orgId}/projects`;
    for (const route of [
      () => api().get(base),
      () => api().post(base).send({ name: 'x' }),
      () => api().get(`${base}/${project.id}`),
      () => api().patch(`${base}/${project.id}`).send({ name: 'x' }),
      () => api().delete(`${base}/${project.id}`),
    ]) {
      const response = await route().set(as(stranger)).expect(404);
      expect(response.body).toMatchObject({ statusCode: 404, code: 'ORGANIZATION_NOT_FOUND' });
    }
    expect(await prisma.project.findUniqueOrThrow({ where: { id: project.id } })).toMatchObject({ name: 'secret' });
    expect(await prisma.project.count({ where: { orgId } })).toBe(1);
  });

  it('lets each role do what the permission matrix says and answers 403 INSUFFICIENT_ROLE otherwise', async () => {
    const moderator = await makeUser('roles-moderator');
    const member = await makeUser('roles-member');
    const guest = await makeUser('roles-guest');
    const orgId = await makeOrg('roles', [
      { actor: moderator, role: 'MODERATOR' },
      { actor: member, role: 'MEMBER' },
      { actor: guest, role: 'GUEST' },
    ]);
    const base = `/api/organizations/${orgId}/projects`;

    const created = await api().post(base).set(as(member)).send({ name: `  ${prefix}-by-member  `, description: 'first' }).expect(201);
    expect(created.body).toMatchObject({ orgId, name: `${prefix}-by-member`, description: 'first' });
    const projectId = created.body.id as string;

    for (const actor of [moderator, member, guest]) {
      await api().get(base).set(as(actor)).expect(200);
      await api().get(`${base}/${projectId}`).set(as(actor)).expect(200);
    }
    for (const route of [
      () => api().post(base).send({ name: 'x' }),
      () => api().patch(`${base}/${projectId}`).send({ name: 'x' }),
      () => api().delete(`${base}/${projectId}`),
    ]) {
      const response = await route().set(as(guest)).expect(403);
      expect(response.body).toMatchObject({ statusCode: 403, code: 'INSUFFICIENT_ROLE' });
    }
    const response = await api().delete(`${base}/${projectId}`).set(as(member)).expect(403);
    expect(response.body).toMatchObject({ code: 'INSUFFICIENT_ROLE' });

    const renamed = await api().patch(`${base}/${projectId}`).set(as(member)).send({ name: `${prefix}-renamed` }).expect(200);
    expect(renamed.body).toMatchObject({ id: projectId, name: `${prefix}-renamed`, description: 'first' });
    await api().delete(`${base}/${projectId}`).set(as(moderator)).expect(204);
    expect(await prisma.project.count({ where: { orgId } })).toBe(0);
  });

  it('rejects invalid input with VALIDATION_ERROR', async () => {
    const moderator = await makeUser('validation');
    const orgId = await makeOrg('validation', [{ actor: moderator, role: 'MODERATOR' }]);
    const base = `/api/organizations/${orgId}/projects`;
    const project = await prisma.project.create({ data: { orgId, name: 'keep', description: 'keep' } });

    for (const body of [{}, { name: '' }, { name: '   ' }, { name: 'x'.repeat(81) }, { name: 5 }, { name: 'ok', description: 5 }, { name: 'ok', description: 'x'.repeat(2001) }, { name: 'ok', orgId: randomUUID() }]) {
      const response = await api().post(base).set(as(moderator)).send(body).expect(400);
      expect(response.body).toMatchObject({ statusCode: 400, code: 'VALIDATION_ERROR' });
    }
    for (const body of [{ name: null }, { name: '' }, { name: 'x'.repeat(81) }, { description: 5 }, { id: randomUUID() }]) {
      const response = await api().patch(`${base}/${project.id}`).set(as(moderator)).send(body).expect(400);
      expect(response.body).toMatchObject({ code: 'VALIDATION_ERROR' });
    }
    expect(await prisma.project.findUniqueOrThrow({ where: { id: project.id } })).toMatchObject({ name: 'keep', description: 'keep' });
    expect(await prisma.project.count({ where: { orgId } })).toBe(1);
  });

  it('updates only the sent fields and clears the description with null', async () => {
    const moderator = await makeUser('update');
    const orgId = await makeOrg('update', [{ actor: moderator, role: 'MODERATOR' }]);
    const base = `/api/organizations/${orgId}/projects`;
    const created = await api().post(base).set(as(moderator)).send({ name: 'one', description: 'text' }).expect(201);
    const url = `${base}/${created.body.id as string}`;

    expect((await api().patch(url).set(as(moderator)).send({ description: 'other' }).expect(200)).body).toMatchObject({ name: 'one', description: 'other' });
    expect((await api().patch(url).set(as(moderator)).send({ name: ' two ' }).expect(200)).body).toMatchObject({ name: 'two', description: 'other' });
    expect((await api().patch(url).set(as(moderator)).send({ description: null }).expect(200)).body).toMatchObject({ name: 'two', description: null });
    expect((await api().get(url).set(as(moderator)).expect(200)).body).toMatchObject({ name: 'two', description: null });
    expect((await api().post(base).set(as(moderator)).send({ name: 'no description' }).expect(201)).body).toHaveProperty('description', null);
  });

  it('lists only the projects of the organization, oldest first, and never reaches the ones of another organization', async () => {
    const alice = await makeUser('iso-alice');
    const bob = await makeUser('iso-bob');
    const orgA = await makeOrg('iso-a', [{ actor: alice, role: 'MODERATOR' }]);
    const orgB = await makeOrg('iso-b', [{ actor: bob, role: 'MODERATOR' }]);
    const baseA = `/api/organizations/${orgA}/projects`;
    await api().post(baseA).set(as(alice)).send({ name: 'a1' }).expect(201);
    await api().post(baseA).set(as(alice)).send({ name: 'a2' }).expect(201);
    const foreign = await prisma.project.create({ data: { orgId: orgB, name: 'b1' } });

    const listed = await api().get(baseA).set(as(alice)).expect(200);
    expect(listed.body.map((p: { name: string }) => p.name)).toEqual(['a1', 'a2']);

    for (const route of [
      () => api().get(`${baseA}/${foreign.id}`),
      () => api().patch(`${baseA}/${foreign.id}`).send({ name: 'hacked' }),
      () => api().delete(`${baseA}/${foreign.id}`),
      () => api().get(`${baseA}/${randomUUID()}`),
    ]) {
      const response = await route().set(as(alice)).expect(404);
      expect(response.body).toMatchObject({ statusCode: 404, code: 'PROJECT_NOT_FOUND' });
    }
    expect(await prisma.project.findUniqueOrThrow({ where: { id: foreign.id } })).toMatchObject({ orgId: orgB, name: 'b1' });
    await api().get(`/api/organizations/${orgB}/projects/${foreign.id}`).set(as(alice)).expect(404);
  });
});
