import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { AvatarService } from '../src/users/avatar.service.js';
import { PrismaService } from '../src/prisma/prisma.service.js';

describe('AvatarService', () => {
  let service: AvatarService;
  let uploadDir: string;

  const prisma = {
    user: {
      findUnique: vi.fn(),
      update: vi.fn(),
    },
  };

  beforeEach(async () => {
    vi.resetAllMocks();

    uploadDir = await mkdtemp(join(tmpdir(), 'avatar-test-'));
    vi.stubEnv('AVATAR_UPLOAD_DIR', uploadDir);

    prisma.user.findUnique.mockResolvedValue({ avatarUrl: 'default.png' });
    prisma.user.update.mockResolvedValue({});

    service = new AvatarService(prisma as unknown as PrismaService);
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    await rm(uploadDir, { recursive: true, force: true });
  });

  async function createTestFile(): Promise<Express.Multer.File> {
    const buffer = await sharp({
      create: {
        width: 20,
        height: 20,
        channels: 3,
        background: '#ffffff',
      },
    })
      .png()
      .toBuffer();

    return { buffer } as Express.Multer.File;
  }

  it('salva un PNG e aggiorna il database', async () => {
    const file = await createTestFile();

    const result = await service.saveAvatar('user-123', file);

    expect(result.avatarUrl).toMatch(/^[\da-f-]{36}\.png$/i);

    const savedFile = await readFile(join(uploadDir, result.avatarUrl));
    const metadata = await sharp(savedFile).metadata();

    expect(metadata.format).toBe('png');
    expect(metadata.width).toBe(256);
    expect(metadata.height).toBe(256);

    expect(prisma.user.update).toHaveBeenCalledWith({
      where: { id: 'user-123' },
      data: { avatarUrl: result.avatarUrl },
    });
  });

  it('rifiuta un file che non è un PNG o JPEG', async () => {
    const file = {
      buffer: Buffer.from('Questo non è un file immagine'),
    } as Express.Multer.File;

    await expect(
      service.saveAvatar('user-123', file),
    ).rejects.toThrow(BadRequestException);

    expect(prisma.user.update).not.toHaveBeenCalled();
    expect(await readdir(uploadDir)).toEqual([]);
  });

  it('elimina il vecchio avatar dopo la sostituzione', async () => {
    const oldAvatar = 'old-avatar.png';
    await writeFile(join(uploadDir, oldAvatar), Buffer.from('old'));

    prisma.user.findUnique.mockResolvedValue({
      avatarUrl: oldAvatar,
    });

    const result = await service.saveAvatar(
      'user-123',
      await createTestFile(),
    );

    const files = await readdir(uploadDir);

    expect(files).toEqual([result.avatarUrl]);
    expect(prisma.user.update).toHaveBeenCalledOnce();
  });

  it('converts a rectangular JPEG to a 256x256 PNG', async () => {
    const buffer = await sharp({ create: {
      width: 80, height: 30, channels: 3, background: '#ff0000',
    } }).jpeg().toBuffer();
    const result = await service.saveAvatar('user-123', { buffer } as Express.Multer.File);
    expect(await sharp(await readFile(join(uploadDir, result.avatarUrl))).metadata())
      .toMatchObject({ format: 'png', width: 256, height: 256 });
  });

  it.each([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    Buffer.from([0xff, 0xd8, 0xff]),
    Buffer.alloc(0),
  ])('rejects corrupt or empty image bytes without writing: %j', async (buffer) => {
    await expect(service.saveAvatar('user-123', { buffer } as Express.Multer.File))
      .rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.user.update).not.toHaveBeenCalled();
    expect(await readdir(uploadDir)).toEqual([]);
  });

  it('removes the new file and keeps the old avatar on database failure', async () => {
    await writeFile(join(uploadDir, 'previous.png'), 'previous');
    prisma.user.findUnique.mockResolvedValue({ avatarUrl: 'previous.png' });
    const failure = new Error('database unavailable');
    prisma.user.update.mockRejectedValue(failure);
    await expect(service.saveAvatar('user-123', await createTestFile())).rejects.toBe(failure);
    expect(await readdir(uploadDir)).toEqual(['previous.png']);
    expect(await readFile(join(uploadDir, 'previous.png'), 'utf8')).toBe('previous');
  });

  it('cleans the file if the user does not exist and Prisma rejects the update', async () => {
    prisma.user.findUnique.mockResolvedValue(null);
    const failure = new Error('Record to update not found');
    prisma.user.update.mockRejectedValue(failure);
    await expect(service.saveAvatar('missing', await createTestFile())).rejects.toBe(failure);
    expect(await readdir(uploadDir)).toEqual([]);
  });

  it('does not write files when looking up the old avatar fails', async () => {
    const failure = new Error('lookup failed');
    prisma.user.findUnique.mockRejectedValue(failure);
    await expect(service.saveAvatar('user-123', await createTestFile())).rejects.toBe(failure);
    expect(prisma.user.update).not.toHaveBeenCalled();
    expect(await readdir(uploadDir)).toEqual([]);
  });


  it('rejects images exceeding the configured 16 million pixel limit', async () => {
    const buffer = await sharp({ create: {
      width: 4001, height: 4000, channels: 3, background: '#ffffff',
    } }).png().toBuffer();
    await expect(service.saveAvatar('user-123', { buffer } as Express.Multer.File))
      .rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.user.update).not.toHaveBeenCalled();
    expect(await readdir(uploadDir)).toEqual([]);
  });

  it.each([false, true])('preserves default.png when database failure is %s', async (fails) => {
    const defaultBytes = Buffer.from('shared default avatar');
    await writeFile(join(uploadDir, 'default.png'), defaultBytes);
    const failure = new Error('database unavailable');
    if (fails) prisma.user.update.mockRejectedValue(failure);
    const operation = service.saveAvatar('user-123', await createTestFile());
    if (fails) await expect(operation).rejects.toBe(failure);
    else await operation;
    expect(await readFile(join(uploadDir, 'default.png'))).toEqual(defaultBytes);
    expect((await readdir(uploadDir)).length).toBe(fails ? 1 : 2);
  });

  it.each(['default.png', 'previous.png'])('keeps %s after invalid upload', async (avatarUrl) => {
    prisma.user.findUnique.mockResolvedValue({ avatarUrl });
    await writeFile(join(uploadDir, avatarUrl), 'previous bytes');
    await expect(service.saveAvatar('user-123', {
      buffer: Buffer.from([0xff, 0xd8, 0xff]),
    } as Express.Multer.File)).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.user.update).not.toHaveBeenCalled();
    expect(await readdir(uploadDir)).toEqual([avatarUrl]);
    expect(await readFile(join(uploadDir, avatarUrl), 'utf8')).toBe('previous bytes');
  });

  describe('getAvatarFile', () => {
    it('reads the complete default PNG stream from DEFAULT_AVATAR_PATH', async () => {
      const bytes = (await createTestFile()).buffer;
      const path = join(uploadDir, 'fixture.png');
      await writeFile(path, bytes);
      vi.stubEnv('DEFAULT_AVATAR_PATH', path);
      const result = await service.getAvatarFile('default.png');
      expect(result.getHeaders().type).toBe('image/png');
      const chunks: Buffer[] = [];
      for await (const chunk of result.getStream()) chunks.push(Buffer.from(chunk));
      expect(Buffer.concat(chunks)).toEqual(bytes);
    });

    it.each([
      '../private.png', '/tmp/private.png', 'private.png',
      '00000000-0000-1000-8000-000000000000.png',
      '00000000-0000-4000-8000-000000000000.jpg',
      '00000000-0000-4000-8000-000000000000.png/../private.png',
      '',
    ])('rejects invalid filename %j before filesystem access', async (filename) => {
      // An existing readable target must still be rejected; a missing target
      // would produce NotFoundException if validation were bypassed.
      await writeFile(join(uploadDir, 'private.png'), 'private content');
      await expect(service.getAvatarFile(filename)).rejects.toBeInstanceOf(BadRequestException);
    });

    it('returns 404 for a valid filename whose file is missing', async () => {
      await expect(service.getAvatarFile('00000000-0000-4000-8000-000000000000.png'))
        .rejects.toBeInstanceOf(NotFoundException);
    });
  });

});