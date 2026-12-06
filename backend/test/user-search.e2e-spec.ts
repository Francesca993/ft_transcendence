import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { vi } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { PrismaService } from '../src/prisma/prisma.service.js';

describe('GET /api/users/search', () => {
  const route = '/api/users/search';
  const prefix = `user-search-${randomUUID()}`;
  const searcherEmail = `${prefix}-searcher@example.com`;
  const targetEmail = `${prefix}-target@example.com`;
  const password = 'a long test password';
  const targetName = 'Search Target';

  let app: INestApplication | undefined;
  let prisma: PrismaService | undefined;
  let accessToken: string;
  let targetId: string;

  beforeAll(async () => {
    const databaseUrl = process.env.TEST_DATABASE_URL;
    if (!databaseUrl || !new URL(databaseUrl).pathname.endsWith('_test')) {
      throw new Error('TEST_DATABASE_URL must point to a dedicated _test database');
    }

    vi.stubEnv('DATABASE_URL', databaseUrl);

    const module = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = module.createNestApplication();
    app.setGlobalPrefix('api');
    await app.init();
    prisma = app.get(PrismaService);

    const server = app.getHttpServer();
    await request(server)
      .post('/api/auth/register')
      .send({ email: searcherEmail, password, displayName: 'Search Caller' })
      .expect(201);

    const target = await request(server)
      .post('/api/auth/register')
      .send({ email: targetEmail, password, displayName: targetName })
      .expect(201);
    expect(target.body.id).toEqual(expect.any(String));
    targetId = target.body.id;

    const login = await request(server)
      .post('/api/auth/login')
      .send({ email: searcherEmail, password })
      .expect(200);
    expect(login.body.accessToken).toEqual(expect.any(String));
    accessToken = login.body.accessToken;
  }, 60_000);

  afterAll(async () => {
    try {
      await prisma?.user.deleteMany({
        where: { email: { in: [searcherEmail, targetEmail] } },
      });
    } finally {
      try {
        await app?.close();
      } finally {
        vi.unstubAllEnvs();
      }
    }
  });

  it('finds another user by email and returns only public search fields', async () => {
    const response = await request(app!.getHttpServer())
      .get(route)
      .query({ q: targetEmail })
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(200);

    expect(response.body).toEqual([
      {
        id: targetId,
        displayName: targetName,
        avatarUrl: 'default.png',
        relationshipStatus: 'NONE',
        friendRequestId: null,
      },
    ]);
  });

  it('returns an empty array when no user matches', async () => {
    const response = await request(app!.getHttpServer())
      .get(route)
      .query({ q: `${prefix}-missing@example.com` })
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(200);

    expect(response.body).toEqual([]);
  });

  it('returns 401 when the access token is missing', async () => {
    await request(app!.getHttpServer())
      .get(route)
      .query({ q: targetEmail })
      .expect(401);
  });
});
