import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/configure-app.js';
import { PrismaService } from '../src/prisma/prisma.service.js';

describe('task search route with PostgreSQL', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  const prefix = `search-http-${randomUUID()}`;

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
    const project = await prisma.project.create({ data: { orgId: org.id, name: 'Project' } });
    return { orgId: org.id, projectId: project.id, url: `/api/organizations/${org.id}/search/tasks` };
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

  it('needs a valid access token', async () => {
    const url = `/api/organizations/${randomUUID()}/search/tasks`;
    await api().get(url).expect(401);
    await api().get(url).set({ authorization: 'Bearer not-a-token' }).expect(401);
  });

  it('answers 404 ORGANIZATION_NOT_FOUND to a user who is not a member and shows nothing of the organization', async () => {
    const owner = await makeUser('hidden-owner');
    const stranger = await makeUser('hidden-stranger');
    const { projectId, url } = await makeOrg('hidden', [{ actor: owner, role: 'MODERATOR' }]);
    await prisma.task.create({ data: { projectId, title: 'secret', position: 0 } });

    const response = await api().get(`${url}?q=secret`).set(as(stranger)).expect(404);

    expect(response.body).toMatchObject({ statusCode: 404, code: 'ORGANIZATION_NOT_FOUND' });
  });

  it('lets every role search, and returns the tasks with their usual fields plus the page and the total', async () => {
    const moderator = await makeUser('roles-moderator');
    const member = await makeUser('roles-member');
    const guest = await makeUser('roles-guest');
    const { projectId, url } = await makeOrg('roles', [
      { actor: moderator, role: 'MODERATOR' },
      { actor: member, role: 'MEMBER' },
      { actor: guest, role: 'GUEST' },
    ]);
    const task = await prisma.task.create({ data: { projectId, title: 'visible', position: 0 } });

    for (const actor of [moderator, member, guest]) {
      const response = await api().get(url).set(as(actor)).expect(200);
      expect(response.body).toMatchObject({ page: 1, pageSize: 20, total: 1 });
      expect(response.body.items).toHaveLength(1);
      expect(response.body.items[0]).toMatchObject({ id: task.id, projectId, title: 'visible', status: 'TODO', version: 1 });
      expect(Object.keys(response.body.items[0] as object).sort()).toEqual(
        ['assigneeId', 'createdAt', 'description', 'dueDate', 'id', 'position', 'projectId', 'status', 'title', 'version'],
      );
    }
  });

  it('applies the text, the filters, the order and the page of the query string', async () => {
    const member = await makeUser('query');
    const { projectId, url } = await makeOrg('query', [{ actor: member, role: 'MEMBER' }]);
    await prisma.task.createMany({
      data: [
        { projectId, title: 'Fix login', status: 'TODO', position: 0, dueDate: new Date('2026-12-05T00:00:00.000Z') },
        { projectId, title: 'Fix logout', status: 'DONE', position: 1, dueDate: new Date('2026-12-20T00:00:00.000Z') },
        { projectId, title: 'Write docs', status: 'TODO', position: 2 },
      ],
    });
    const titlesOf = async (query: string) =>
      ((await api().get(`${url}?${query}`).set(as(member)).expect(200)).body.items as { title: string }[]).map(({ title }) => title);

    expect(await titlesOf('q=FIX&sort=title&order=asc')).toEqual(['Fix login', 'Fix logout']);
    expect(await titlesOf('sort=title&order=asc&skip=2')).toEqual(['Fix login', 'Fix logout', 'Write docs']);
    expect(await titlesOf('q=fix&status=DONE')).toEqual(['Fix logout']);
    expect(await titlesOf('dueFrom=2026-12-10T00:00:00.000Z&dueTo=2026-12-31T00:00:00.000Z')).toEqual(['Fix logout']);
    expect(await titlesOf(`projectId=${projectId}&sort=title&order=desc&page=2&pageSize=2`)).toEqual(['Fix login']);
    const paged = await api().get(`${url}?sort=title&order=asc&page=2&pageSize=2`).set(as(member)).expect(200);
    expect(paged.body).toMatchObject({ page: 2, pageSize: 2, total: 3 });
  });

  it('does not return the tasks of another organization of the same user', async () => {
    const user = await makeUser('two-orgs');
    const first = await makeOrg('two-orgs-first', [{ actor: user, role: 'MEMBER' }]);
    const second = await makeOrg('two-orgs-second', [{ actor: user, role: 'MEMBER' }]);
    await prisma.task.create({ data: { projectId: first.projectId, title: 'in the first', position: 0 } });
    await prisma.task.create({ data: { projectId: second.projectId, title: 'in the second', position: 0 } });

    const response = await api().get(`${first.url}?projectId=${second.projectId}`).set(as(user)).expect(200);
    expect(response.body).toMatchObject({ items: [], total: 0 });

    const own = await api().get(first.url).set(as(user)).expect(200);
    expect((own.body.items as { title: string }[]).map(({ title }) => title)).toEqual(['in the first']);
  });

  it('rejects invalid, repeated or unknown parameters with VALIDATION_ERROR', async () => {
    const member = await makeUser('validation');
    const { url } = await makeOrg('validation', [{ actor: member, role: 'MEMBER' }]);

    for (const query of [
      'q=a&q=b',
      `q=${'x'.repeat(101)}`,
      'status=ARCHIVED',
      'assigneeId=not-a-uuid',
      'projectId=not-a-uuid',
      'dueFrom=tomorrow',
      'sort=password',
      'order=sideways',
      'page=0',
      'pageSize=101',
      'orgId=other',
      'unknown=1',
    ]) {
      const response = await api().get(`${url}?${query}`).set(as(member)).expect(400);
      expect(response.body).toMatchObject({ statusCode: 400, code: 'VALIDATION_ERROR' });
    }
  });
});
