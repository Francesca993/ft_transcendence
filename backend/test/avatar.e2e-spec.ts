import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import request from 'supertest';
import sharp from 'sharp';
import { AppModule } from '../src/app.module.js';
import { PrismaService } from '../src/prisma/prisma.service.js';

describe('avatar HTTP uploads with PostgreSQL', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let uploadDir: string;
  let userId: string;
  let token: string;
  let previousUploadDir: string | undefined;
  const prefix = `avatar-${randomUUID()}`;

  beforeAll(async () => {
    const url = process.env.TEST_DATABASE_URL;
    if (!url || !new URL(url).pathname.endsWith('_test')) {
      throw new Error('TEST_DATABASE_URL must point to a dedicated database whose name ends in _test');
    }
    process.env.DATABASE_URL = url;
    previousUploadDir = process.env.AVATAR_UPLOAD_DIR;
    uploadDir = await mkdtemp(join(tmpdir(), 'avatar-http-'));
    process.env.AVATAR_UPLOAD_DIR = uploadDir;
    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = module.createNestApplication();
    app.setGlobalPrefix('api');
    await app.init();
    prisma = app.get(PrismaService);
  });

  beforeEach(async () => {
    const user = await prisma.user.create({ data: {
      email: `${prefix}-${randomUUID()}@example.com`, displayName: 'Avatar User',
    } });
    userId = user.id;
    token = await app.get(JwtService).signAsync({ sub: userId });
    for (const name of await readdir(uploadDir)) await rm(join(uploadDir, name));
  });

  afterAll(async () => {
    try {
      if (prisma) await prisma.user.deleteMany({ where: { email: { startsWith: prefix } } });
    } finally {
      try { if (app) await app.close(); }
      finally {
        if (uploadDir) await rm(uploadDir, { recursive: true, force: true });
        if (previousUploadDir === undefined) delete process.env.AVATAR_UPLOAD_DIR;
        else process.env.AVATAR_UPLOAD_DIR = previousUploadDir;
      }
    }
  });

  const upload = (buffer: Buffer, name = 'avatar.png') => request(app.getHttpServer())
    .post('/api/users/me/avatar').set('Authorization', `Bearer ${token}`)
    .attach('file', buffer, name);

  async function image(format: 'png' | 'jpeg') {
    return sharp({ create: { width: 60, height: 30, channels: 3, background: '#00ff00' } })
      .toFormat(format).toBuffer();
  }

  it.each(['png', 'jpeg'] as const)('processes a real %s, persists its filename and replaces it', async (format) => {
    const before = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
    const first = await upload(await image(format), `avatar.${format}`).expect(201);
    expect(first.body).toEqual({ avatarUrl: expect.stringMatching(/^[\da-f-]{36}\.png$/i) });
    expect(await sharp(await readFile(join(uploadDir, first.body.avatarUrl))).metadata())
      .toMatchObject({ format: 'png', width: 256, height: 256 });
    expect(await prisma.user.findUniqueOrThrow({ where: { id: userId } }))
      .toMatchObject({ ...before, avatarUrl: first.body.avatarUrl, updatedAt: expect.any(Date) });
    const second = await upload(await image('png')).expect(201);
    expect(second.body.avatarUrl).not.toBe(first.body.avatarUrl);
    expect(await readdir(uploadDir)).toEqual([second.body.avatarUrl]);
    expect(await prisma.user.findUniqueOrThrow({ where: { id: userId } }))
      .toMatchObject({ avatarUrl: second.body.avatarUrl });
  });

  it.each([
    Buffer.from('not an image'),
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    Buffer.from([0xff, 0xd8, 0xff]),
  ])('rejects invalid bytes without changing files or database: %j', async (buffer) => {
    const first = await upload(await image('png')).expect(201);
    const before = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
    await upload(buffer).expect(400);
    expect(await prisma.user.findUniqueOrThrow({ where: { id: userId } })).toEqual(before);
    expect(await readdir(uploadDir)).toEqual([first.body.avatarUrl]);
  });

  it('rejects files larger than 2 MiB before processing', async () => {
    await upload(Buffer.alloc(2 * 1024 * 1024 + 1)).expect(413);
    expect(await readdir(uploadDir)).toEqual([]);
    expect(await prisma.user.findUniqueOrThrow({ where: { id: userId } })).toMatchObject({ avatarUrl: null });
  });

  it('requires a file', async () => {
    await request(app.getHttpServer()).post('/api/users/me/avatar')
      .set('Authorization', `Bearer ${token}`).expect(400);
    expect(await readdir(uploadDir)).toEqual([]);
  });

  it('requires authentication before storing a file', async () => {
    await request(app.getHttpServer()).post('/api/users/me/avatar')
      .attach('file', await image('png'), 'avatar.png').expect(401);
    expect(await readdir(uploadDir)).toEqual([]);
    expect(await prisma.user.findUniqueOrThrow({ where: { id: userId } })).toMatchObject({ avatarUrl: null });
  });

  it('does not leave a new file behind when a valid JWT names a missing user', async () => {
    token = await app.get(JwtService).signAsync({ sub: randomUUID() });
    // Missing users should have the same 404 semantics as GET/PATCH /users/me.
    try {
      await upload(await image('png')).expect(404);
    } finally {
      expect(await readdir(uploadDir)).toEqual([]);
    }
  });
});
