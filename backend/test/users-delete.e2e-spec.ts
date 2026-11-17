
import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import request from 'supertest';

import { AppModule } from '../src/app.module.js';
import { PrismaService } from '../src/prisma/prisma.service.js';

describe('DELETE /api/users/me', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;

  const prefix = `delete-user-${randomUUID()}`;
  const orgIds: string[] = [];
  const previousDatabaseUrl = process.env.DATABASE_URL;

  beforeAll(async () => {
    const url = process.env.TEST_DATABASE_URL;

    if (!url || !new URL(url).pathname.endsWith('_test')) {
      throw new Error('A dedicated test database is required');
    }

    process.env.DATABASE_URL = url;

    const module = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = module.createNestApplication();
    app.setGlobalPrefix('api');
    await app.init();

    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);
  });

  afterAll(async () => {
    try {
      if (prisma) {
        await prisma.organization.deleteMany({
          where: { id: { in: orgIds } },
        });

        await prisma.user.deleteMany({
          where: { email: { startsWith: prefix } },
        });
      }
    } finally {
      if (app) await app.close();

      if (previousDatabaseUrl === undefined) {
        delete process.env.DATABASE_URL;
      } else {
        process.env.DATABASE_URL = previousDatabaseUrl;
      }
    }
  });

  async function createUser() {
    const user = await prisma.user.create({
      data: {
        email: `${prefix}-${randomUUID()}@example.com`,
        displayName: 'Delete Test User',
      },
    });

    const token = await jwt.signAsync({
      sub: user.id,
    });

    return { user, token };
  }

  it('rejects deletion without authentication', async () => {
    await request(app.getHttpServer())
      .delete('/api/users/me')
      .expect(401);
  });

  it('deletes an ordinary user', async () => {
    const { user, token } = await createUser();

    await request(app.getHttpServer())
      .delete('/api/users/me')
      .set('Authorization', `Bearer ${token}`)
      .expect(204);

    const savedUser = await prisma.user.findUnique({
      where: { id: user.id },
    });

    expect(savedUser).toBeNull();
  });

  it('blocks deletion of the last moderator', async () => {
    const { user, token } = await createUser();

    const org = await prisma.organization.create({
      data: {
        name: `${prefix}-organization`,
        memberships: {
          create: {
            userId: user.id,
            role: 'MODERATOR',
          },
        },
      },
    });

    orgIds.push(org.id);

    const response = await request(app.getHttpServer())
      .delete('/api/users/me')
      .set('Authorization', `Bearer ${token}`)
      .expect(409);

    expect(response.body.code).toBe('LAST_MODERATOR');

    const savedUser = await prisma.user.findUnique({
      where: { id: user.id },
    });

    expect(savedUser).not.toBeNull();
  });

  it('allows deletion if another moderator remains', async () => {
    const first = await createUser();
    const second = await createUser();

    const org = await prisma.organization.create({
      data: {
        name: `${prefix}-shared`,
        memberships: {
          create: [
            { userId: first.user.id, role: 'MODERATOR' },
            { userId: second.user.id, role: 'MODERATOR' },
          ],
        },
      },
    });

    orgIds.push(org.id);

    await request(app.getHttpServer())
      .delete('/api/users/me')
      .set('Authorization', `Bearer ${first.token}`)
      .expect(204);

    expect(
      await prisma.user.findUnique({
        where: { id: first.user.id },
      }),
    ).toBeNull();

    const remainingModerators = await prisma.membership.count({
      where: {
        orgId: org.id,
        role: 'MODERATOR',
      },
    });

    expect(remainingModerators).toBe(1);
  });
});
