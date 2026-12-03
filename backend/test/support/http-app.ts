import { randomUUID } from 'node:crypto';
import { JwtService } from '@nestjs/jwt';
import { Test, type TestingModuleBuilder } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../../src/app.module.js';
import { configureApp } from '../../src/configure-app.js';
import { PrismaService } from '../../src/prisma/prisma.service.js';

export type OrgRole = 'MODERATOR' | 'MEMBER' | 'GUEST';

export interface TestUser {
  id: string;
  token: string;
}

export async function startApp(label: string, configure = (builder: TestingModuleBuilder) => builder) {
  const url = process.env.TEST_DATABASE_URL;
  if (!url || !new URL(url).pathname.endsWith('_test')) {
    throw new Error('TEST_DATABASE_URL must point to a dedicated database whose name ends in _test');
  }
  process.env.DATABASE_URL = url;

  const module = await configure(Test.createTestingModule({ imports: [AppModule] })).compile();
  const app = module.createNestApplication();
  configureApp(app);
  await app.init();

  const prisma = app.get(PrismaService);
  const jwt = app.get(JwtService, { strict: false });
  const prefix = `${label}-${randomUUID()}`;

  const api = () => request(app.getHttpServer());

  const as = (user: TestUser) => ({ authorization: `Bearer ${user.token}` });

  const makeUser = async (suffix: string): Promise<TestUser> => {
    const user = await prisma.user.create({
      data: { email: `${prefix}-${suffix}@example.com`, displayName: `User ${suffix}` },
    });
    return { id: user.id, token: await jwt.signAsync({ sub: user.id }) };
  };

  const makeOrg = async (suffix: string, members: { user: TestUser; role: OrgRole }[]) => {
    const org = await prisma.organization.create({
      data: {
        name: `${prefix}-${suffix}`,
        memberships: { create: members.map(({ user, role }) => ({ userId: user.id, role })) },
      },
    });
    return org.id;
  };

  const close = async () => {
    try {
      await prisma.organization.deleteMany({ where: { name: { startsWith: prefix } } });
      await prisma.user.deleteMany({ where: { email: { startsWith: prefix } } });
    } finally {
      await app.close();
    }
  };

  return { app, prisma, api, as, makeUser, makeOrg, close };
}

export type TestApp = Awaited<ReturnType<typeof startApp>>;
