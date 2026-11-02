import 'reflect-metadata';
import { randomUUID, scrypt } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { PrismaService } from '../src/prisma/prisma.service.js';

describe('registration with PostgreSQL', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const prefix = `registration-${randomUUID()}`;
  const password = 'a long test password';
  const input = (suffix: string) => ({ email: `${prefix}-${suffix}@example.com`, password, displayName: 'Test User' });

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

  afterAll(async () => {
    try {
      if (prisma) await prisma.user.deleteMany({ where: { email: { startsWith: prefix } } });
    } finally {
      if (app) await app.close();
    }
  });

  it('creates and reads a user, hashes the password and returns only public fields', async () => {
    const data = input('created');
    const response = await request(app.getHttpServer()).post('/api/auth/register').send({
      ...data, email: ` ${data.email.toUpperCase()} `, displayName: ' Test User ',
    }).expect(201);
    expect(response.body).toMatchObject({
      email: data.email, displayName: 'Test User', systemRole: 'USER', preferredLanguage: 'it', avatarUrl: null,
    });
    expect(response.body.id).toEqual(expect.any(String));
    expect(response.body).not.toHaveProperty('password');
    expect(response.body).not.toHaveProperty('passwordHash');

    const saved = await prisma.user.findUniqueOrThrow({ where: { email: data.email } });
    expect(saved.id).toBe(response.body.id);
    expect(saved.passwordHash).not.toBe(password);
    const [algorithm, n, r, p, salt, hash] = saved.passwordHash!.split('$');
    expect(algorithm).toBe('scrypt');
    const derived = await new Promise<Buffer>((resolve, reject) => {
      scrypt(password, salt!, 64, { N: Number(n), r: Number(r), p: Number(p), maxmem: 256 * 1024 * 1024 }, (error, key) => {
        if (error) reject(error);
        else resolve(key);
      });
    });
    expect(derived.toString('hex')).toBe(hash);
  });

  it('returns 409 for an email already registered, including case differences', async () => {
    const data = input('duplicate');
    await request(app.getHttpServer()).post('/api/auth/register').send(data).expect(201);
    const response = await request(app.getHttpServer()).post('/api/auth/register')
      .send({ ...data, email: data.email.toUpperCase() }).expect(409);
    expect(response.body.code).toBe('EMAIL_ALREADY_EXISTS');
    expect(await prisma.user.count({ where: { email: data.email } })).toBe(1);
  });

  it('handles simultaneous registrations with the same email', async () => {
    const data = input('concurrent');
    const responses = await Promise.all([
      request(app.getHttpServer()).post('/api/auth/register').send(data),
      request(app.getHttpServer()).post('/api/auth/register').send(data),
    ]);
    expect(responses.map((response) => response.status).sort((a, b) => a - b)).toEqual([201, 409]);
    expect(await prisma.user.count({ where: { email: data.email } })).toBe(1);
  });

  it.each([
    { password: 'short' },
    { email: 'invalid' },
    { displayName: ' ' },
    { systemRole: 'ADMIN' },
    { passwordHash: 'injected' },
  ])('rejects invalid input without creating a user: %j', async (override) => {
    const data = input(randomUUID());
    const response = await request(app.getHttpServer()).post('/api/auth/register').send({ ...data, ...override }).expect(400);
    expect(response.body.code).toBe('VALIDATION_ERROR');
    expect(await prisma.user.count({ where: { email: data.email } })).toBe(0);
  });
});
