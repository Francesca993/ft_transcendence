import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { BadRequestException } from '@nestjs/common';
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

    prisma.user.findUnique.mockResolvedValue({ avatarUrl: null });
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
});