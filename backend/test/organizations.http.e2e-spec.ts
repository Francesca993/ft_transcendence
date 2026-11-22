import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/configure-app.js';
import { PrismaService } from '../src/prisma/prisma.service.js';

describe('organization routes with PostgreSQL', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  const prefix = `org-http-${randomUUID()}`;

  const makeUser = async (suffix: string) => {
    const user = await prisma.user.create({ data: { email: `${prefix}-${suffix}@example.com`, displayName: `User ${suffix}` } });
    return { id: user.id, token: await jwt.signAsync({ sub: user.id }) };
  };
  type Actor = Awaited<ReturnType<typeof makeUser>>;
  const as = (actor: Actor) => ({ authorization: `Bearer ${actor.token}` });
  const api = () => request(app.getHttpServer());
  const createOrg = async (owner: Actor, suffix: string) => {
    const response = await api().post('/api/organizations').set(as(owner)).send({ name: `${prefix}-${suffix}` }).expect(201);
    return response.body.id as string;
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
    await api().post('/api/organizations').send({ name: 'x' }).expect(401);
    await api().get('/api/organizations').expect(401);
    await api().get(`/api/organizations/${randomUUID()}`).set({ authorization: 'Bearer not-a-token' }).expect(401);
    await api().get(`/api/organizations/${randomUUID()}/members`).expect(401);
  });

  it('creates an organization for its creator, who then sees it in the list as MODERATOR', async () => {
    const owner = await makeUser('create');
    const created = await api().post('/api/organizations').set(as(owner)).send({ name: `  ${prefix}-created  ` }).expect(201);
    expect(created.body).toMatchObject({ name: `${prefix}-created` });
    expect(created.body.id).toEqual(expect.any(String));

    const listed = await api().get('/api/organizations').set(as(owner)).expect(200);
    expect(listed.body).toMatchObject([{ id: created.body.id, name: `${prefix}-created`, role: 'MODERATOR' }]);
  });

  it('rejects an invalid name or an unknown field with VALIDATION_ERROR', async () => {
    const owner = await makeUser('validation');
    for (const body of [{}, { name: '' }, { name: '   ' }, { name: 'x'.repeat(81) }, { name: 5 }, { name: 'ok', admin: true }]) {
      const response = await api().post('/api/organizations').set(as(owner)).send(body).expect(400);
      expect(response.body).toMatchObject({ statusCode: 400, code: 'VALIDATION_ERROR' });
    }
  });

  it('answers 404 ORGANIZATION_NOT_FOUND to a user who is not a member, on every :orgId route', async () => {
    const owner = await makeUser('hidden-owner');
    const stranger = await makeUser('hidden-stranger');
    const orgId = await createOrg(owner, 'hidden');
    const routes = [
      () => api().get(`/api/organizations/${orgId}`),
      () => api().patch(`/api/organizations/${orgId}`).send({ name: 'x' }),
      () => api().delete(`/api/organizations/${orgId}`),
      () => api().get(`/api/organizations/${orgId}/members`),
      () => api().post(`/api/organizations/${orgId}/members`).send({ userId: stranger.id }),
      () => api().patch(`/api/organizations/${orgId}/members/${owner.id}`).send({ role: 'GUEST' }),
      () => api().delete(`/api/organizations/${orgId}/members/${owner.id}`),
    ];
    for (const route of routes) {
      const response = await route().set(as(stranger)).expect(404);
      expect(response.body).toMatchObject({ statusCode: 404, code: 'ORGANIZATION_NOT_FOUND' });
    }
    expect(await prisma.membership.count({ where: { orgId } })).toBe(1);
  });

  it('lets each role do what the permission matrix says and answers 403 INSUFFICIENT_ROLE otherwise', async () => {
    const moderator = await makeUser('roles-moderator');
    const member = await makeUser('roles-member');
    const guest = await makeUser('roles-guest');
    const orgId = await createOrg(moderator, 'roles');
    const added = await api().post(`/api/organizations/${orgId}/members`).set(as(moderator)).send({ userId: member.id }).expect(201);
    expect(added.body).toMatchObject({ userId: member.id, orgId, role: 'MEMBER' });
    await api().post(`/api/organizations/${orgId}/members`).set(as(moderator)).send({ userId: guest.id, role: 'GUEST' }).expect(201);

    for (const actor of [member, guest]) {
      await api().get(`/api/organizations/${orgId}`).set(as(actor)).expect(200);
      await api().get(`/api/organizations/${orgId}/members`).set(as(actor)).expect(200);
      for (const route of [
        () => api().patch(`/api/organizations/${orgId}`).send({ name: 'x' }),
        () => api().delete(`/api/organizations/${orgId}`),
        () => api().post(`/api/organizations/${orgId}/members`).send({ userId: randomUUID() }),
        () => api().patch(`/api/organizations/${orgId}/members/${moderator.id}`).send({ role: 'GUEST' }),
        () => api().delete(`/api/organizations/${orgId}/members/${moderator.id}`),
      ]) {
        const response = await route().set(as(actor)).expect(403);
        expect(response.body).toMatchObject({ statusCode: 403, code: 'INSUFFICIENT_ROLE' });
      }
    }
    const members = await api().get(`/api/organizations/${orgId}/members`).set(as(guest)).expect(200);
    expect(members.body).toMatchObject([
      { userId: moderator.id, displayName: 'User roles-moderator', role: 'MODERATOR' },
      { userId: member.id, role: 'MEMBER' },
      { userId: guest.id, role: 'GUEST' },
    ]);
    expect(members.body[0]).toHaveProperty('avatarUrl', 'default.png');
  });

  it('lets the moderator rename the organization', async () => {
    const moderator = await makeUser('rename');
    const orgId = await createOrg(moderator, 'rename');
    const response = await api().patch(`/api/organizations/${orgId}`).set(as(moderator)).send({ name: ` ${prefix}-renamed ` }).expect(200);
    expect(response.body).toMatchObject({ id: orgId, name: `${prefix}-renamed` });
    await api().patch(`/api/organizations/${orgId}`).set(as(moderator)).send({ name: '' }).expect(400);
  });

  it('manages members through unknown users, duplicates, invalid bodies, role changes, the last moderator and removals', async () => {
    const moderator = await makeUser('members-moderator');
    const other = await makeUser('members-other');
    const orgId = await createOrg(moderator, 'members');
    const members = `/api/organizations/${orgId}/members`;

    expect((await api().post(members).set(as(moderator)).send({ userId: randomUUID() }).expect(404)).body.code).toBe('USER_NOT_FOUND');
    expect((await api().post(members).set(as(moderator)).send({ userId: moderator.id }).expect(409)).body.code).toBe('MEMBER_ALREADY_EXISTS');
    for (const body of [{}, { userId: 'not-a-uuid' }, { userId: other.id, role: 'ADMIN' }, { userId: other.id, extra: 1 }]) {
      expect((await api().post(members).set(as(moderator)).send(body).expect(400)).body.code).toBe('VALIDATION_ERROR');
    }

    await api().post(members).set(as(moderator)).send({ userId: other.id }).expect(201);
    expect((await api().patch(`${members}/${other.id}`).set(as(moderator)).send({ role: 'ADMIN' }).expect(400)).body.code).toBe('VALIDATION_ERROR');
    expect((await api().patch(`${members}/${randomUUID()}`).set(as(moderator)).send({ role: 'GUEST' }).expect(404)).body.code).toBe('MEMBER_NOT_FOUND');

    expect((await api().patch(`${members}/${moderator.id}`).set(as(moderator)).send({ role: 'MEMBER' }).expect(409)).body.code).toBe('LAST_MODERATOR');
    expect((await api().delete(`${members}/${moderator.id}`).set(as(moderator)).expect(409)).body.code).toBe('LAST_MODERATOR');

    const promoted = await api().patch(`${members}/${other.id}`).set(as(moderator)).send({ role: 'MODERATOR' }).expect(200);
    expect(promoted.body).toMatchObject({ userId: other.id, orgId, role: 'MODERATOR' });
    await api().patch(`${members}/${moderator.id}`).set(as(other)).send({ role: 'MEMBER' }).expect(200);

    await api().delete(`${members}/${moderator.id}`).set(as(other)).expect(204);
    expect((await api().delete(`${members}/${moderator.id}`).set(as(other)).expect(404)).body.code).toBe('MEMBER_NOT_FOUND');
    await api().get(`/api/organizations/${orgId}`).set(as(moderator)).expect(404);
  });

  it('deletes the organization for its moderator, with its memberships and projects', async () => {
    const moderator = await makeUser('delete');
    const orgId = await createOrg(moderator, 'delete');
    await prisma.project.create({ data: { orgId, name: `${prefix}-project` } });

    await api().delete(`/api/organizations/${orgId}`).set(as(moderator)).expect(204);

    await api().get(`/api/organizations/${orgId}`).set(as(moderator)).expect(404);
    expect(await prisma.membership.count({ where: { orgId } })).toBe(0);
    expect(await prisma.project.count({ where: { orgId } })).toBe(0);
    expect((await api().get('/api/organizations').set(as(moderator)).expect(200)).body).toEqual([]);
  });
});
