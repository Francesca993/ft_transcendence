
import 'reflect-metadata';
import { randomUUID, scrypt } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import request from 'supertest';

import { AppModule } from '../src/app.module.js';
import { PrismaService } from '../src/prisma/prisma.service.js';

describe('Authentication E2E with PostgreSQL', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;

  const prefix = `auth-test-${randomUUID()}`;
  const password = 'a long test password';
  const createdOrgIds: string[] = [];

  const input = (suffix: string) => ({
    email: `${prefix}-${suffix.slice(0, 16)}@example.com`,
    password,
    displayName: 'Test User',
  });

  beforeAll(async () => {
    const url = process.env.TEST_DATABASE_URL;

    if (!url || !new URL(url).pathname.endsWith('_test')) {
      throw new Error(
        'TEST_DATABASE_URL must point to a dedicated database whose name ends in _test',
      );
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
          where: { id: { in: createdOrgIds } },
        });

        await prisma.user.deleteMany({
          where: { email: { startsWith: prefix } },
        });
      }
    } finally {
      if (app) await app.close();
    }
  });

  async function registerAndLogin(suffix: string) {
    const data = input(suffix);

    const registration = await request(app.getHttpServer())
      .post('/api/auth/register')
      .send(data)
      .expect(201);

    const login = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({
        email: data.email,
        password: data.password,
      })
      .expect(200);

    expect(login.body.accessToken).toEqual(expect.any(String));

    return {
      userId: registration.body.id as string,
      email: data.email,
      accessToken: login.body.accessToken as string,
    };
  }

  // --------------------------------------------------
  // REGISTRATION
  // --------------------------------------------------

  it('creates a user, hashes password and returns only public fields', async () => {
    const data = input('created');

    const response = await request(app.getHttpServer())
      .post('/api/auth/register')
      .send({
        ...data,
        email: ` ${data.email.toUpperCase()} `,
        displayName: ' Test User ',
      })
      .expect(201);

    expect(response.body).toMatchObject({
      email: data.email,
      displayName: 'Test User',
      systemRole: 'USER',
      preferredLanguage: 'it',
      avatarUrl: 'default.png',
    });

    expect(response.body.id).toEqual(expect.any(String));
    expect(response.body).not.toHaveProperty('password');
    expect(response.body).not.toHaveProperty('passwordHash');

    const saved = await prisma.user.findUniqueOrThrow({
      where: { email: data.email },
    });

    expect(saved.id).toBe(response.body.id);
    expect(saved.passwordHash).not.toBe(password);

    const [algorithm, n, r, p, salt, hash] =
      saved.passwordHash!.split('$');

    expect(algorithm).toBe('scrypt');

    const derived = await new Promise<Buffer>((resolve, reject) => {
      scrypt(
        password,
        salt!,
        64,
        {
          N: Number(n),
          r: Number(r),
          p: Number(p),
          maxmem: 256 * 1024 * 1024,
        },
        (error, key) => {
          if (error) reject(error);
          else resolve(key);
        },
      );
    });

    expect(derived.toString('hex')).toBe(hash);
  });

  it('returns 409 for an already registered email', async () => {
    const data = input('duplicate');

    await request(app.getHttpServer())
      .post('/api/auth/register')
      .send(data)
      .expect(201);

    const response = await request(app.getHttpServer())
      .post('/api/auth/register')
      .send({
        ...data,
        email: data.email.toUpperCase(),
      })
      .expect(409);

    expect(response.body.code).toBe('EMAIL_ALREADY_EXISTS');

    expect(
      await prisma.user.count({
        where: { email: data.email },
      }),
    ).toBe(1);
  });

  it('handles simultaneous registrations with the same email', async () => {
    const data = input('concurrent');

    const responses = await Promise.all([
      request(app.getHttpServer())
        .post('/api/auth/register')
        .send(data),

      request(app.getHttpServer())
        .post('/api/auth/register')
        .send(data),
    ]);

    expect(
      responses
        .map((response) => response.status)
        .sort((a, b) => a - b),
    ).toEqual([201, 409]);

    expect(
      await prisma.user.count({
        where: { email: data.email },
      }),
    ).toBe(1);
  });

  it.each([
    { password: 'short' },
    { email: 'invalid' },
    { displayName: ' ' },
    { systemRole: 'ADMIN' },
    { passwordHash: 'injected' },
  ])('rejects invalid registration data: %j', async (override) => {
    const data = input(randomUUID());

    const response = await request(app.getHttpServer())
      .post('/api/auth/register')
      .send({ ...data, ...override })
      .expect(400);

    expect(response.body.code).toBe('VALIDATION_ERROR');

    expect(
      await prisma.user.count({
        where: { email: data.email },
      }),
    ).toBe(0);
  });

  // --------------------------------------------------
  // LOGIN
  // --------------------------------------------------

  it('returns an access token with correct credentials', async () => {
    const data = input('login-success');

    await request(app.getHttpServer())
      .post('/api/auth/register')
      .send(data)
      .expect(201);

    const response = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({
        email: data.email,
        password: data.password,
      })
      .expect(200);

    expect(response.body.accessToken).toEqual(expect.any(String));
    expect(response.body).not.toHaveProperty('passwordHash');
  });

  it('rejects an incorrect password', async () => {
    const data = input('wrong-password');

    await request(app.getHttpServer())
      .post('/api/auth/register')
      .send(data)
      .expect(201);

    const response = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({
        email: data.email,
        password: 'incorrect password',
      })
      .expect(401);

    expect(response.body.statusCode).toBe(401);
    expect(response.body).not.toHaveProperty('accessToken');
  });

  it('rejects login with an unknown email', async () => {
    const data = input('unknown-email');

    const response = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({
        email: data.email,
        password: data.password,
      })
      .expect(401);

    expect(response.body.statusCode).toBe(401);
    expect(response.body).not.toHaveProperty('accessToken');
  });

  // --------------------------------------------------
  // JWT GUARD
  // --------------------------------------------------

  it('rejects /me without a JWT', async () => {
    await request(app.getHttpServer())
      .get('/api/users/me')
      .expect(401);
  });

  it('rejects /me with a fake JWT', async () => {
    await request(app.getHttpServer())
      .get('/api/users/me')
      .set('Authorization', 'Bearer fake-token')
      .expect(401);
  });

  it('rejects /me with an incorrect authorization scheme', async () => {
    const user = await registerAndLogin('wrong-scheme');

    await request(app.getHttpServer())
      .get('/api/users/me')
      .set('Authorization', `Basic ${user.accessToken}`)
      .expect(401);
  });

  it('rejects /me with an expired JWT', async () => {
    const user = await registerAndLogin('expired-token');

    const expiredToken = await jwt.signAsync(
      { sub: user.userId },
      { expiresIn: -1 },
    );

    await request(app.getHttpServer())
      .get('/api/users/me')
      .set('Authorization', `Bearer ${expiredToken}`)
      .expect(401);
  });

  // --------------------------------------------------
  // AUTHENTICATED PROFILE
  // --------------------------------------------------

  it('returns the authenticated user profile without sensitive fields', async () => {
    const user = await registerAndLogin('profile');

    const response = await request(app.getHttpServer())
      .get('/api/users/me')
      .set('Authorization', `Bearer ${user.accessToken}`)
      .expect(200);

    expect(response.body).toMatchObject({
      id: user.userId,
      email: user.email,
      displayName: 'Test User',
      avatarUrl: 'default.png',
      systemRole: 'USER',
      preferredLanguage: 'it',
      organizations: [],
    });

    expect(response.body.createdAt).toEqual(expect.any(String));
    expect(response.body).not.toHaveProperty('password');
    expect(response.body).not.toHaveProperty('passwordHash');
  });

  it('returns the organizations and roles of the authenticated user', async () => {
    const user = await registerAndLogin('organizations');

    const moderatorOrg = await prisma.organization.create({
      data: {
        name: 'Test Moderator Organization',
        memberships: {
          create: {
            userId: user.userId,
            role: 'MODERATOR',
          },
        },
      },
    });

    createdOrgIds.push(moderatorOrg.id);

    const guestOrg = await prisma.organization.create({
      data: {
        name: 'Test Guest Organization',
        memberships: {
          create: {
            userId: user.userId,
            role: 'GUEST',
          },
        },
      },
    });

    createdOrgIds.push(guestOrg.id);

    const response = await request(app.getHttpServer())
      .get('/api/users/me')
      .set('Authorization', `Bearer ${user.accessToken}`)
      .expect(200);

    expect(response.body.id).toBe(user.userId);
    expect(response.body.organizations).toHaveLength(2);

    expect(response.body.organizations).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: moderatorOrg.id,
          name: moderatorOrg.name,
          role: 'MODERATOR',
        }),
        expect.objectContaining({
          id: guestOrg.id,
          name: guestOrg.name,
          role: 'GUEST',
        }),
      ]),
    );

    expect(response.body).not.toHaveProperty('passwordHash');
  });

  it('does not expose another user organizations', async () => {
    const firstUser = await registerAndLogin('owner');
    const secondUser = await registerAndLogin('other-user');

    const organization = await prisma.organization.create({
      data: {
        name: 'Private Test Organization',
        memberships: {
          create: {
            userId: firstUser.userId,
            role: 'MODERATOR',
          },
        },
      },
    });

    createdOrgIds.push(organization.id);

    const response = await request(app.getHttpServer())
      .get('/api/users/me')
      .set('Authorization', `Bearer ${secondUser.accessToken}`)
      .expect(200);

    expect(response.body.id).toBe(secondUser.userId);
    expect(response.body.organizations).toEqual([]);
  });
  
  it('updates the authenticated user display name', async () => {
    const user = await registerAndLogin('update-name');
    
    const response = await request(app.getHttpServer())
    .patch('/api/users/me')
    .set('Authorization', `Bearer ${user.accessToken}`)
    .send({ displayName: 'Nuovo Nome' })
    .expect(200);
    
    expect(response.body.displayName).toBe('Nuovo Nome');
    
    const saved = await prisma.user.findUniqueOrThrow({
      where: { id: user.userId },
    });
    
    expect(saved.displayName).toBe('Nuovo Nome');
  });

  it.each([
    { displayName: '  Nome aggiornato  ' },
    { preferredLanguage: 'en' },
    { preferredLanguage: 'es' },
    { preferredLanguage: 'it' },
    { displayName: 'Nome e lingua', preferredLanguage: 'es' },
    { displayName: 'x'.repeat(80) },
  ])('persists a partial profile update without changing other fields: %j', async (changes) => {
    const user = await registerAndLogin(randomUUID());
    const before = await prisma.user.findUniqueOrThrow({ where: { id: user.userId } });
    const response = await request(app.getHttpServer())
      .patch('/api/users/me')
      .set('Authorization', `Bearer ${user.accessToken}`)
      .send(changes).expect(200);
    const expected = {
      displayName: changes.displayName?.trim() ?? before.displayName,
      preferredLanguage: changes.preferredLanguage ?? before.preferredLanguage,
    };
    expect(response.body).toMatchObject({ id: user.userId, email: before.email, ...expected });
    expect(Object.keys(response.body).sort()).toEqual([
      'id', 'email', 'displayName', 'avatarUrl', 'systemRole', 'preferredLanguage', 'createdAt',
    ].sort());
    const saved = await prisma.user.findUniqueOrThrow({ where: { id: user.userId } });
    expect(saved).toMatchObject({
      ...expected, email: before.email, passwordHash: before.passwordHash,
      avatarUrl: before.avatarUrl, systemRole: before.systemRole, createdAt: before.createdAt,
    });
    const profile = await request(app.getHttpServer()).get('/api/users/me')
      .set('Authorization', `Bearer ${user.accessToken}`).expect(200);
    expect(profile.body).toMatchObject(expected);
  });

  it.each([
    {}, { displayName: '' }, { displayName: '   ' }, { displayName: 'x'.repeat(81) },
    { displayName: 42 }, { displayName: [] }, { displayName: {} },
    { preferredLanguage: 'fr' }, { preferredLanguage: 'EN' }, { preferredLanguage: '' },
    { preferredLanguage: 42 }, { preferredLanguage: [] }, { preferredLanguage: {} },
    { systemRole: 'ADMIN' }, { passwordHash: 'injected' }, { email: 'other@example.com' },
    { id: randomUUID(), displayName: 'Injected' },
  ])('rejects invalid profile updates without persistence: %j', async (changes) => {
    const user = await registerAndLogin(randomUUID());
    const before = await prisma.user.findUniqueOrThrow({ where: { id: user.userId } });
    await request(app.getHttpServer()).patch('/api/users/me')
      .set('Authorization', `Bearer ${user.accessToken}`).send(changes).expect(400);
    expect(await prisma.user.findUniqueOrThrow({ where: { id: user.userId } })).toEqual(before);
  });

  // Null is an invalid type for these non-nullable database columns. Keep this
  // regression visible if @IsOptional lets it reach Prisma instead of returning 400.
  it.each([{ displayName: null }, { preferredLanguage: null }])(
    'rejects null profile values: %j', async (changes) => {
      const user = await registerAndLogin(randomUUID());
      const before = await prisma.user.findUniqueOrThrow({ where: { id: user.userId } });
      await request(app.getHttpServer()).patch('/api/users/me')
        .set('Authorization', `Bearer ${user.accessToken}`).send(changes).expect(400);
      expect(await prisma.user.findUniqueOrThrow({ where: { id: user.userId } })).toEqual(before);
    },
  );

  it('rejects profile updates without authentication', async () => {
    await request(app.getHttpServer()).patch('/api/users/me').send({ displayName: 'Name' }).expect(401);
  });

  it('updates only the user identified by the token', async () => {
    const first = await registerAndLogin(randomUUID());
    const second = await registerAndLogin(randomUUID());
    const before = await prisma.user.findUniqueOrThrow({ where: { id: second.userId } });
    await request(app.getHttpServer()).patch('/api/users/me')
      .set('Authorization', `Bearer ${first.accessToken}`)
      .send({ userId: second.userId, displayName: 'Injected' }).expect(400);
    await request(app.getHttpServer()).patch('/api/users/me')
      .set('Authorization', `Bearer ${first.accessToken}`)
      .send({ displayName: 'Only first' }).expect(200);
    expect(await prisma.user.findUniqueOrThrow({ where: { id: second.userId } })).toEqual(before);
  });

  it('returns 404 for a valid token whose user no longer exists', async () => {
    const token = await jwt.signAsync({ sub: randomUUID() });
    await request(app.getHttpServer()).get('/api/users/me')
      .set('Authorization', `Bearer ${token}`).expect(404);
    await request(app.getHttpServer()).patch('/api/users/me')
      .set('Authorization', `Bearer ${token}`).send({ displayName: 'Missing' }).expect(404);
  });

});