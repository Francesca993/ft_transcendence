
import 'reflect-metadata';

import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import request from 'supertest';

import { AppModule } from '../src/app.module.js';
import { PrismaService } from '../src/prisma/prisma.service.js';

describe('login with PostgreSQL', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  let testSecret: string;
  let userId: string;

  const prefix = `login-${randomUUID()}`;
  const email = `${prefix}@example.com`;
  const password = 'UnaPasswordDiProva123!';

  beforeAll(async () => {
    const url = process.env.TEST_DATABASE_URL;
    const secret = process.env.JWT_ACCESS_SECRET;

    if (!url || !new URL(url).pathname.endsWith('_test')) {
      throw new Error(
        'TEST_DATABASE_URL must point to a dedicated database whose name ends in _test',
      );
    }

    if (!secret || Buffer.byteLength(secret, 'utf8') < 32) {
      throw new Error(
        'Invalid JWT_ACCESS_SECRET in test environment',
      );
    }

    testSecret = secret;
    process.env.DATABASE_URL = url;

    const module = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = module.createNestApplication();
    app.setGlobalPrefix('api');

    await app.init();

    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);

    const response = await request(app.getHttpServer())
      .post('/api/auth/register')
      .send({
        email,
        password,
        displayName: 'Login Test User',
      })
      .expect(201);

    userId = response.body.id;
  }, 60000);

  afterAll(async () => {
    try {
      if (prisma) {
        await prisma.user.deleteMany({
          where: {
            email: {
              startsWith: prefix,
            },
          },
        });
      }
    } finally {
      if (app) {
        await app.close();
      }
    }
  });

  it('logs in with valid credentials and returns a valid JWT', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({
        email,
        password,
      })
      .expect(200);

    expect(response.body).toEqual({
      accessToken: expect.any(String),
    });

    expect(response.body).not.toHaveProperty('password');
    expect(response.body).not.toHaveProperty('passwordHash');

    const payload = await jwt.verifyAsync<{
      sub: string;
      iat: number;
      exp: number;
    }>(response.body.accessToken, {
      secret: testSecret,
      algorithms: ['HS256'],
    });

    expect(payload.sub).toBe(userId);
    expect(payload.iat).toEqual(expect.any(Number));
    expect(payload.exp).toEqual(expect.any(Number));
    expect(payload.exp - payload.iat).toBe(24 * 60 * 60);
  }, 30000);

  it('normalizes the email before login', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({
        email: `  ${email.toUpperCase()}  `,
        password,
      })
      .expect(200);

    expect(response.body.accessToken).toEqual(expect.any(String));
  }, 30000);

  it('rejects an incorrect password', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({
        email,
        password: 'PasswordSbagliata123!',
      })
      .expect(401);

    expect(response.body.statusCode).toBe(401);
    expect(response.body).not.toHaveProperty('accessToken');
    expect(response.body).not.toHaveProperty('passwordHash');
  }, 30000);

  it('rejects an unknown email', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({
        email: `${prefix}-missing@example.com`,
        password,
      })
      .expect(401);

    expect(response.body.statusCode).toBe(401);
    expect(response.body).not.toHaveProperty('accessToken');
  });

  it('rejects an account without a local password', async () => {
    const noPasswordEmail = `${prefix}-no-password@example.com`;

    await prisma.user.create({
      data: {
        email: noPasswordEmail,
        displayName: 'No Password User',
        systemRole: 'USER',
        passwordHash: null,
      },
    });

    const response = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({
        email: noPasswordEmail,
        password,
      })
      .expect(401);

    expect(response.body.statusCode).toBe(401);
    expect(response.body).not.toHaveProperty('accessToken');
  });

  it('does not trim or modify the password', async () => {
    await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({
        email,
        password: ` ${password} `,
      })
      .expect(401);
  }, 30000);

  it.each([
    { email: 'invalid-email', password },
    { email, password: '' },
    { email, password: 12345 },
    { email },
    { password },
    { email, password, systemRole: 'ADMIN' },
    { email, password, passwordHash: 'injected' },
  ])('rejects invalid login input: %j', async (input) => {
    const response = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send(input)
      .expect(400);

    expect(response.body.code).toBe('VALIDATION_ERROR');
    expect(response.body).not.toHaveProperty('accessToken');
  });
});
