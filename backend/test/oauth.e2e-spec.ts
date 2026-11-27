import 'reflect-metadata';
import { createHash, randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import { generateKeyPair, SignJWT, createLocalJWKSet, exportJWK } from 'jose';
import { vi } from 'vitest';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { PrismaService } from '../src/prisma/prisma.service.js';

const keys = vi.hoisted(() => ({
  resolver: undefined as ReturnType<typeof createLocalJWKSet> | undefined,
}));
// Keep real signature/claim verification, replacing only remote key discovery.
vi.mock('jose', async (original) => ({
  ...(await original<typeof import('jose')>()),
  createRemoteJWKSet:
    () =>
    (...args: Parameters<ReturnType<typeof createLocalJWKSet>>) =>
      keys.resolver!(...args),
}));
const hash = (s: string) => createHash('sha256').update(s).digest('hex');
type Provider = '42' | 'google';

describe('OAuth with PostgreSQL and simulated providers', () => {
  let app: INestApplication, prisma: PrismaService, jwt: JwtService;
  let privateKey: Awaited<ReturnType<typeof generateKeyPair>>['privateKey'];
  const prefix = `oauth-${randomUUID()}`;
  const states: string[] = [],
    codes: string[] = [];
  let email: string,
    subject: string,
    nonce: string,
    mode: string,
    fortyTwoId: number;
  const fetchMock = vi.fn();
  beforeAll(async () => {
    const url = process.env.TEST_DATABASE_URL;
    if (!url || !new URL(url).pathname.endsWith('_test'))
      throw new Error('TEST_DATABASE_URL must name a dedicated _test database');
    vi.stubEnv('DATABASE_URL', url);
    vi.stubEnv(
      'JWT_ACCESS_SECRET',
      'test-only-0123456789abcdef0123456789abcdef',
    );
    for (const p of ['FORTYTWO', 'GOOGLE']) {
      vi.stubEnv(`${p}_CLIENT_ID`, 'fake-client');
      vi.stubEnv(`${p}_CLIENT_SECRET`, 'fake-secret');
      vi.stubEnv(`${p}_REDIRECT_URI`, 'https://app.example.test/callback');
    }
    const pair = await generateKeyPair('RS256');
    privateKey = pair.privateKey;
    keys.resolver = createLocalJWKSet({
      keys: [
        { ...(await exportJWK(pair.publicKey)), kid: 'test', alg: 'RS256' },
      ],
    });
    vi.stubGlobal('fetch', fetchMock);
    const module = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = module.createNestApplication();
    app.setGlobalPrefix('api');
    await app.init();
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);
  }, 60000);
  beforeEach(() => {
    email = `${prefix}-${randomUUID()}@example.test`;
    subject = randomUUID();
    mode = 'valid';
    fortyTwoId = Math.floor(Math.random() * 1e12) + 1;
    fetchMock.mockReset();
    fetchMock.mockImplementation(async (url: string, init: RequestInit) => {
      if (url.endsWith('/oauth/token')) {
        expect(new URLSearchParams(String(init.body)).get('code')).toBe(
          'fake-code',
        );
        return Response.json({
          access_token: 'fake-token',
          token_type: 'bearer',
        });
      }
      if (url === 'https://api.intra.42.fr/v2/me') {
        expect(init.headers).toMatchObject({
          Authorization: 'Bearer fake-token',
        });
        return Response.json({
          id: fortyTwoId,
          login: 'fake',
          email,
          displayname: 'Test',
        });
      }
      if (url === 'https://oauth2.googleapis.com/token') {
        expect(new URLSearchParams(String(init.body)).get('code')).toBe(
          'fake-code',
        );
        const id_token =
          mode === 'invalid'
            ? 'invalid.token'
            : await new SignJWT({
                email,
                email_verified: true,
                name: 'Test',
                nonce: mode === 'wrong-nonce' ? '0'.repeat(64) : nonce,
              })
                .setProtectedHeader({ alg: 'RS256', kid: 'test' })
                .setSubject(subject)
                .setIssuer('https://accounts.google.com')
                .setAudience('fake-client')
                .setIssuedAt()
                .setExpirationTime('5m')
                .sign(privateKey);
        return Response.json({ id_token });
      }
      throw new Error(`Unexpected network request: ${url}`);
    });
  });
  afterAll(async () => {
    try {
      if (prisma) {
        await prisma.oAuthState.deleteMany({
          where: { stateHash: { in: states } },
        });
        await prisma.oAuthLoginCode.deleteMany({
          where: { codeHash: { in: codes } },
        });
        await prisma.user.deleteMany({
          where: { email: { startsWith: prefix } },
        });
      }
    } finally {
      if (app) await app.close();
      vi.unstubAllGlobals();
      vi.unstubAllEnvs();
    }
  });
  function cookie(r: request.Response, name: string) {
    const value = (r.headers['set-cookie'] as unknown as string[]).find((v) =>
      v.startsWith(`${name}=`),
    );
    expect(value).toBeDefined();
    return value!.split(';')[0]!;
  }
  async function start(p: Provider, token?: string) {
    const r = token
      ? await request(app.getHttpServer())
          .post('/api/auth/oauth/42/link')
          .set('Authorization', `Bearer ${token}`)
          .expect(200)
      : await request(app.getHttpServer())
          .get(`/api/auth/oauth/${p}`)
          .expect(302);
    const url = new URL(token ? r.body.authorizationUrl : r.headers.location);
    const state = url.searchParams.get('state')!;
    expect(state).toMatch(/^[a-f0-9]{64}$/);
    expect(url.origin).toBe(
      p === '42' ? 'https://api.intra.42.fr' : 'https://accounts.google.com',
    );
    expect(url.searchParams.get('scope')).toBe(
      p === '42' ? 'public' : 'openid email profile',
    );
    expect(url.searchParams.get('response_type')).toBe('code');
    expect(url.searchParams.get('client_id')).toBe('fake-client');
    if (p === 'google') {
      nonce = url.searchParams.get('nonce')!;
      expect(nonce).toBe(hash(`google-oidc-nonce:${state}`));
    }
    const c = cookie(r, 'oauth_state');
    expect(c).toBe(`oauth_state=${state}`);
    const header = r.headers['set-cookie'][0];
    for (const flag of [
      'HttpOnly',
      'Secure',
      'SameSite=Lax',
      `Path=/api/auth/oauth/${p}/callback`,
    ])
      expect(header).toContain(flag);
    states.push(hash(`${p === '42' ? 'FORTYTWO' : 'GOOGLE'}:${state}`));
    return { state, c };
  }
  function callback(p: Provider, state: string, c?: string) {
    const req = request(app.getHttpServer())
      .get(`/api/auth/oauth/${p}/callback`)
      .query({ state, code: 'fake-code' });
    return c ? req.set('Cookie', c) : req;
  }
  async function ticket(p: Provider) {
    const s = await start(p);
    const r = await callback(p, s.state, s.c).expect(303);
    const url = new URL(r.headers.location, 'https://app.example.test');
    expect(url.pathname).toBe('/auth/callback');
    expect([...url.searchParams.keys()]).toEqual(['code']);
    expect(r.headers.location).not.toMatch(/accessToken|eyJ/);
    const code = url.searchParams.get('code')!;
    expect(code).toMatch(/^[a-f0-9]{64}$/);
    codes.push(hash(code));
    return { code, c: cookie(r, 'oauth_login_browser') };
  }
  function exchange(code: string, c?: string) {
    const req = request(app.getHttpServer())
      .post('/api/auth/oauth/exchange')
      .send({ code });
    return c ? req.set('Cookie', c) : req;
  }
  const user = () =>
    prisma.user.create({ data: { email, displayName: 'Local Test' } });
  describe.each<Provider>(['42', 'google'])('%s', (p) => {
    it('creates then reuses the user by provider ID and exchanges a single-use ticket for JWT', async () => {
      const t = await ticket(p);
      const r = await exchange(t.code, t.c).expect(200);
      expect(r.body).toEqual({ accessToken: expect.any(String) });
      const account = await prisma.oAuthAccount.findUniqueOrThrow({
        where: {
          provider_providerId: {
            provider: p === '42' ? 'FORTYTWO' : 'GOOGLE',
            providerId: p === '42' ? String(fortyTwoId) : subject,
          },
        },
      });
      expect((await jwt.verifyAsync(r.body.accessToken)).sub).toBe(
        account.userId,
      );
      expect(
        await prisma.user.findUnique({ where: { id: account.userId } }),
      ).toMatchObject({ email });
      email = `${prefix}-${randomUUID()}@example.test`;
      const second = await ticket(p);
      const repeated = await exchange(second.code, second.c).expect(200);
      expect((await jwt.verifyAsync(repeated.body.accessToken)).sub).toBe(
        account.userId,
      );
      expect(
        await prisma.oAuthAccount.count({ where: { userId: account.userId } }),
      ).toBe(1);
      await exchange(t.code, t.c).expect(401);
    });
    it.each(['missing', 'wrong', 'expired'])(
      'rejects %s exchange cookie/code',
      async (kind) => {
        const t = await ticket(p);
        if (kind === 'expired')
          await prisma.oAuthLoginCode.update({
            where: { codeHash: hash(t.code) },
            data: { expiresAt: new Date(0) },
          });
        const r = await exchange(
          t.code,
          kind === 'missing'
            ? undefined
            : kind === 'wrong'
              ? `oauth_login_browser=${'f'.repeat(64)}`
              : t.c,
        ).expect(401);
        expect(r.body).not.toHaveProperty('accessToken');
        if (kind !== 'expired') await exchange(t.code, t.c).expect(200);
      },
    );
    it.each([
      'expired',
      'consumed',
      'other-provider',
      'missing-cookie',
      'wrong-cookie',
    ])('rejects %s state before contacting provider', async (kind) => {
      const s = await start(p);
      if (kind === 'expired')
        await prisma.oAuthState.update({
          where: { stateHash: states.at(-1)! },
          data: { expiresAt: new Date(0) },
        });
      if (kind === 'consumed') {
        const r = await callback(p, s.state, s.c).expect(303);
        codes.push(
          hash(
            new URL(
              r.headers.location,
              'https://example.test',
            ).searchParams.get('code')!,
          ),
        );
        fetchMock.mockClear();
      }
      await callback(
        kind === 'other-provider' ? (p === '42' ? 'google' : '42') : p,
        s.state,
        kind === 'missing-cookie'
          ? undefined
          : kind === 'wrong-cookie'
            ? `oauth_state=${'f'.repeat(64)}`
            : s.c,
      ).expect(401);
      expect(fetchMock).not.toHaveBeenCalled();
    });
  });
  it.each<Provider>(['42', 'google'])(
    'sends the browser back to the app when the user denies %s',
    async (p) => {
      const s = await start(p);
      await request(app.getHttpServer())
        .get(`/api/auth/oauth/${p}/callback`)
        .query({ state: s.state, error: 'access_denied' })
        .set('Cookie', s.c)
        .expect(303)
        .expect('Location', '/auth/callback?error=access_denied');
      expect(fetchMock).not.toHaveBeenCalled();
      await callback(p, s.state, s.c).expect(401);
    },
  );
  it('links 42 to the authenticated user and refuses an identity owned by someone else', async () => {
    const owner = await user();
    const s = await start('42', await jwt.signAsync({ sub: owner.id }));
    await callback('42', s.state, s.c)
      .expect(303)
      .expect('Location', '/?oauth_link=success');
    expect(
      await prisma.oAuthAccount.findUnique({
        where: {
          provider_providerId: {
            provider: 'FORTYTWO',
            providerId: String(fortyTwoId),
          },
        },
      }),
    ).toMatchObject({ userId: owner.id });
    email = `${prefix}-${randomUUID()}@example.test`;
    const other = await user();
    const t = await start('42', await jwt.signAsync({ sub: other.id }));
    const r = await callback('42', t.state, t.c).expect(409);
    expect(r.body.code).toBe('OAUTH_IDENTITY_ALREADY_LINKED');
    expect(
      await prisma.oAuthAccount.count({ where: { userId: other.id } }),
    ).toBe(0);
  });
  it('returns ACCOUNT_LINK_REQUIRED for a Google email belonging to a local account', async () => {
    const local = await user();
    const s = await start('google');
    const r = await callback('google', s.state, s.c).expect(409);
    expect(r.body.code).toBe('ACCOUNT_LINK_REQUIRED');
    expect(
      await prisma.oAuthAccount.count({ where: { userId: local.id } }),
    ).toBe(0);
  });
  it.each(['invalid', 'wrong-nonce'])(
    'rejects Google %s ID token',
    async (kind) => {
      mode = kind;
      const s = await start('google');
      await callback('google', s.state, s.c).expect(401);
      expect(await prisma.user.count({ where: { email } })).toBe(0);
    },
  );
  it.each<Provider>(['42', 'google'])(
    'REGRESSION: rejects a %s code issued before account deletion',
    async (provider) => {
      const t = await ticket(provider);
      const u = await prisma.user.findUniqueOrThrow({ where: { email } });
      await request(app.getHttpServer())
        .delete('/api/users/me')
        .set('Authorization', `Bearer ${await jwt.signAsync({ sub: u.id })}`)
        .expect(204);
      expect(await prisma.user.findUnique({ where: { id: u.id } })).toBeNull();
      const r = await exchange(t.code, t.c).expect(401);
      expect(r.body).not.toHaveProperty('accessToken');
      expect(
        await prisma.oAuthLoginCode.findUnique({
          where: { codeHash: hash(t.code) },
        }),
      ).toBeNull();
      await exchange(t.code, t.c).expect(401);
    },
  );
});
