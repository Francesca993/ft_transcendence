import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, readdir, rm, copyFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import request from 'supertest';
import sharp from 'sharp';
import { AppModule } from '../src/app.module.js';
import { PrismaService } from '../src/prisma/prisma.service.js';

describe('avatar HTTP uploads and downloads with PostgreSQL', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let uploadDir: string;
  let userId: string;
  let token: string;
  const previousUploadDir = process.env.AVATAR_UPLOAD_DIR;
  const previousDefaultPath = process.env.DEFAULT_AVATAR_PATH;
  const previousDatabaseUrl = process.env.DATABASE_URL;
  let fixtureDir: string;
  let defaultBytes: Buffer;
  const prefix = `avatar-${randomUUID()}`;

  beforeAll(async () => {
    const url = process.env.TEST_DATABASE_URL;
    if (!url || !new URL(url).pathname.endsWith('_test')) {
      throw new Error('TEST_DATABASE_URL must point to a dedicated database whose name ends in _test');
    }
    process.env.DATABASE_URL = url;
    uploadDir = await mkdtemp(join(tmpdir(), 'avatar-http-'));
    process.env.AVATAR_UPLOAD_DIR = uploadDir;
    fixtureDir = await mkdtemp(join(tmpdir(), 'avatar-default-http-'));
    const defaultPath = join(fixtureDir, 'default.png');
    await copyFile(new URL('../assets/avatars/default.png', import.meta.url), defaultPath);
    defaultBytes = await readFile(defaultPath);
    process.env.DEFAULT_AVATAR_PATH = defaultPath;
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
        if (fixtureDir) await rm(fixtureDir, { recursive: true, force: true });
        if (previousDefaultPath === undefined) delete process.env.DEFAULT_AVATAR_PATH;
        else process.env.DEFAULT_AVATAR_PATH = previousDefaultPath;
        if (previousDatabaseUrl === undefined) delete process.env.DATABASE_URL;
        else process.env.DATABASE_URL = previousDatabaseUrl;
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
    expect(await prisma.user.findUniqueOrThrow({ where: { id: userId } })).toMatchObject({ avatarUrl: 'default.png' });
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
    expect(await prisma.user.findUniqueOrThrow({ where: { id: userId } })).toMatchObject({ avatarUrl: 'default.png' });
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
  it('creates users with default.png and streams the default PNG without JWT', async () => {
    expect(await prisma.user.findUniqueOrThrow({ where: { id: userId } }))
      .toMatchObject({ avatarUrl: 'default.png' });
    const response = await request(app.getHttpServer())
      .get(`/api/users/${userId}/avatar`).buffer(true)
      .expect('Content-Type', /image\/png/).expect(200);
    expect(Buffer.isBuffer(response.body)).toBe(true);
    expect(response.body).toEqual(defaultBytes);
    expect(await sharp(response.body).metadata()).toMatchObject({ format: 'png' });
  });

  it('streams the generated 256x256 PNG after JPEG upload without JWT', async () => {
    const uploaded = await upload(await image('jpeg'), 'avatar.jpg').expect(201);
    const response = await request(app.getHttpServer())
      .get(`/api/users/${userId}/avatar`).buffer(true)
      .expect('Content-Type', /image\/png/).expect(200);
    expect(Buffer.isBuffer(response.body)).toBe(true);
    expect(response.body).toEqual(await readFile(join(uploadDir, uploaded.body.avatarUrl)));
    expect(await sharp(response.body).metadata())
      .toMatchObject({ format: 'png', width: 256, height: 256 });
    expect(await readFile(process.env.DEFAULT_AVATAR_PATH!)).toEqual(defaultBytes);
  });

  it('returns 404 for a missing user without JWT', async () => {
    await request(app.getHttpServer()).get(`/api/users/${randomUUID()}/avatar`)
      .expect(404).expect(({ body }) => expect(body.message).toBe('User not found'));
  });

  it('rejects a filename in the database that attempts to read outside uploads', async () => {
    await prisma.user.update({ where: { id: userId }, data: {
      avatarUrl: `../${fixtureDir.split('/').pop()}/default.png`,
    } });
    await request(app.getHttpServer()).get(`/api/users/${userId}/avatar`)
      .expect(400).expect(({ body }) => expect(body.message).toBe('Invalid avatar filename'));
    expect(await readFile(process.env.DEFAULT_AVATAR_PATH!)).toEqual(defaultBytes);
  });

  it('returns 404 when the uploaded custom avatar file disappears', async () => {
    const uploaded = await upload(await image('jpeg'), 'avatar.jpg').expect(201);
    await rm(join(uploadDir, uploaded.body.avatarUrl));
    await request(app.getHttpServer()).get(`/api/users/${userId}/avatar`)
      .expect(404).expect(({ body }) => expect(body.message).toBe('Avatar file not found'));
    expect(await prisma.user.findUniqueOrThrow({ where: { id: userId } }))
      .toMatchObject({ avatarUrl: uploaded.body.avatarUrl });
  });

  it('keeps the default avatar after an invalid first upload', async () => {
    await upload(Buffer.from('not an image')).expect(400);
    expect(await prisma.user.findUniqueOrThrow({ where: { id: userId } }))
      .toMatchObject({ avatarUrl: 'default.png' });
    expect(await readdir(uploadDir)).toEqual([]);
    const response = await request(app.getHttpServer())
      .get(`/api/users/${userId}/avatar`).buffer(true).expect(200);
    expect(response.body).toEqual(defaultBytes);
  });

});
