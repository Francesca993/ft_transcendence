import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/configure-app.js';
import { PrismaService } from '../src/prisma/prisma.service.js';

describe('comment routes with PostgreSQL', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  const prefix = `comment-http-${randomUUID()}`;

  const makeUser = async (suffix: string) => {
    const user = await prisma.user.create({ data: { email: `${prefix}-${suffix}@example.com`, displayName: `User ${suffix}` } });
    return { id: user.id, token: await jwt.signAsync({ sub: user.id }) };
  };
  type Actor = Awaited<ReturnType<typeof makeUser>>;
  const as = (actor: Actor) => ({ authorization: `Bearer ${actor.token}` });
  const api = () => request(app.getHttpServer());
  const makeTask = async (suffix: string, members: { actor: Actor; role: 'MODERATOR' | 'MEMBER' | 'GUEST' }[]) => {
    const org = await prisma.organization.create({
      data: { name: `${prefix}-${suffix}`, memberships: { create: members.map(({ actor, role }) => ({ userId: actor.id, role })) } },
    });
    const project = await prisma.project.create({ data: { orgId: org.id, name: 'Project' } });
    const task = await prisma.task.create({ data: { projectId: project.id, title: 'Task', position: 0 } });
    return { orgId: org.id, projectId: project.id, taskId: task.id, base: `/api/organizations/${org.id}/projects/${project.id}/tasks/${task.id}/comments` };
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
    const base = `/api/organizations/${randomUUID()}/projects/${randomUUID()}/tasks/${randomUUID()}/comments`;
    await api().get(base).expect(401);
    await api().post(base).send({ text: 'x' }).expect(401);
    await api().delete(`${base}/${randomUUID()}`).set({ authorization: 'Bearer not-a-token' }).expect(401);
  });

  it('answers 404 ORGANIZATION_NOT_FOUND to a user who is not a member, on every route', async () => {
    const owner = await makeUser('hidden-owner');
    const stranger = await makeUser('hidden-stranger');
    const { taskId, base } = await makeTask('hidden', [{ actor: owner, role: 'MODERATOR' }]);
    const comment = await prisma.comment.create({ data: { taskId, authorId: owner.id, text: 'secret' } });

    for (const route of [() => api().get(base), () => api().post(base).send({ text: 'x' }), () => api().delete(`${base}/${comment.id}`)]) {
      const response = await route().set(as(stranger)).expect(404);
      expect(response.body).toMatchObject({ statusCode: 404, code: 'ORGANIZATION_NOT_FOUND' });
    }
    expect(await prisma.comment.findMany({ where: { taskId } })).toMatchObject([{ id: comment.id, text: 'secret' }]);
  });

  it('lets each role do what the permission matrix says and answers 403 INSUFFICIENT_ROLE otherwise', async () => {
    const moderator = await makeUser('roles-moderator');
    const member = await makeUser('roles-member');
    const colleague = await makeUser('roles-colleague');
    const guest = await makeUser('roles-guest');
    const { taskId, base } = await makeTask('roles', [
      { actor: moderator, role: 'MODERATOR' },
      { actor: member, role: 'MEMBER' },
      { actor: colleague, role: 'MEMBER' },
      { actor: guest, role: 'GUEST' },
    ]);

    const guestWrite = await api().post(base).set(as(guest)).send({ text: 'x' }).expect(403);
    expect(guestWrite.body).toMatchObject({ statusCode: 403, code: 'INSUFFICIENT_ROLE' });
    const byMember = (await api().post(base).set(as(member)).send({ text: 'by member' }).expect(201)).body as { id: string };
    const byModerator = (await api().post(base).set(as(moderator)).send({ text: 'by moderator' }).expect(201)).body as { id: string };
    for (const actor of [moderator, member, colleague, guest]) {
      const listed = await api().get(base).set(as(actor)).expect(200);
      expect(listed.body).toHaveLength(2);
    }

    const refused = await api().delete(`${base}/${byMember.id}`).set(as(colleague)).expect(403);
    expect(refused.body).toMatchObject({ statusCode: 403, code: 'INSUFFICIENT_ROLE' });
    await api().delete(`${base}/${byMember.id}`).set(as(guest)).expect(403);
    await api().delete(`${base}/${byModerator.id}`).set(as(member)).expect(403);
    expect(await prisma.comment.count({ where: { taskId } })).toBe(2);

    await api().delete(`${base}/${byMember.id}`).set(as(member)).expect(204);
    await api().delete(`${base}/${byModerator.id}`).set(as(moderator)).expect(204);
    expect(await prisma.comment.count({ where: { taskId } })).toBe(0);
  });

  it('lets a moderator delete the comment of a member', async () => {
    const moderator = await makeUser('moderate-moderator');
    const member = await makeUser('moderate-member');
    const { taskId, base } = await makeTask('moderate', [
      { actor: moderator, role: 'MODERATOR' },
      { actor: member, role: 'MEMBER' },
    ]);
    const created = await api().post(base).set(as(member)).send({ text: 'to be removed' }).expect(201);

    await api().delete(`${base}/${created.body.id as string}`).set(as(moderator)).expect(204);

    expect(await prisma.comment.count({ where: { taskId } })).toBe(0);
  });

  it('returns the comment with its author and nothing else about the author', async () => {
    const member = await makeUser('shape');
    const { taskId, base } = await makeTask('shape', [{ actor: member, role: 'MEMBER' }]);

    const created = await api().post(base).set(as(member)).send({ text: '  hello  ' }).expect(201);

    expect(created.body).toEqual({
      id: expect.any(String),
      taskId,
      text: 'hello',
      createdAt: expect.any(String),
      author: { id: member.id, displayName: 'User shape' },
    });
    expect((await api().get(base).set(as(member)).expect(200)).body).toEqual([created.body]);
  });

  it('keeps the comments of a deleted account and shows them with a null author', async () => {
    const reader = await makeUser('leaver-reader');
    const leaver = await makeUser('leaver');
    const { base } = await makeTask('leaver', [
      { actor: reader, role: 'MEMBER' },
      { actor: leaver, role: 'MEMBER' },
    ]);
    const created = await api().post(base).set(as(leaver)).send({ text: 'last words' }).expect(201);
    await api().delete('/api/users/me').set(as(leaver)).expect(204);

    const listed = await api().get(base).set(as(reader)).expect(200);

    expect(listed.body).toEqual([{ ...created.body, author: null }]);
  });

  it('answers 404 TASK_NOT_FOUND and COMMENT_NOT_FOUND for what does not exist in the route', async () => {
    const member = await makeUser('missing');
    const { orgId, projectId, base } = await makeTask('missing', [{ actor: member, role: 'MEMBER' }]);
    const ghost = `/api/organizations/${orgId}/projects/${projectId}/tasks/${randomUUID()}/comments`;

    for (const route of [() => api().get(ghost), () => api().post(ghost).send({ text: 'x' }), () => api().delete(`${ghost}/${randomUUID()}`)]) {
      expect((await route().set(as(member)).expect(404)).body).toMatchObject({ code: 'TASK_NOT_FOUND' });
    }
    expect((await api().delete(`${base}/${randomUUID()}`).set(as(member)).expect(404)).body).toMatchObject({ code: 'COMMENT_NOT_FOUND' });
  });

  it('rejects invalid input with VALIDATION_ERROR', async () => {
    const member = await makeUser('validation');
    const { taskId, base } = await makeTask('validation', [{ actor: member, role: 'MEMBER' }]);

    for (const body of [{}, { text: '' }, { text: '   ' }, { text: 'x'.repeat(2001) }, { text: 5 }, { text: 'ok', authorId: member.id }, { text: 'ok', taskId }]) {
      const response = await api().post(base).set(as(member)).send(body).expect(400);
      expect(response.body).toMatchObject({ statusCode: 400, code: 'VALIDATION_ERROR' });
    }
    expect(await prisma.comment.count({ where: { taskId } })).toBe(0);
  });
});
