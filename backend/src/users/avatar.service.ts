import { BadRequestException, Injectable, Logger, NotFoundException, StreamableFile } from '@nestjs/common';
import sharp from 'sharp';
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile, unlink, open } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { PrismaService } from '../prisma/prisma.service.js';
import { hasPrismaCode } from '../common/prisma-errors.js';
import { isUUID } from 'class-validator';
import { createReadStream } from 'node:fs';

@Injectable()
export class AvatarService {
    constructor(private readonly prisma: PrismaService) { }
    private readonly logger = new Logger(AvatarService.name);

    private isPng(buffer: Buffer): boolean {
        const pngSignature = Buffer.from([
            0x89, 0x50, 0x4e, 0x47,
            0x0d, 0x0a, 0x1a, 0x0a,
        ]);

        return (
            buffer.length >= pngSignature.length &&
            buffer.subarray(0, 8).equals(pngSignature)
        );
    }

    private isJpeg(buffer: Buffer): boolean {
        const jpegSignature = Buffer.from([0xff, 0xd8, 0xff]);

        return (
            buffer.length >= jpegSignature.length &&
            buffer.subarray(0, 3).equals(jpegSignature)
        );
    }

    async saveAvatar(userId: string, file: Express.Multer.File): Promise<{ avatarUrl: string }> {
        if (!file.buffer || (!this.isPng(file.buffer) && !this.isJpeg(file.buffer))) {
            throw new BadRequestException('Only PNG and JPEG images are allowed');
        }

        let processedImage: Buffer;
        const previousUser = await this.prisma.user.findUnique({
            where: { id: userId },
            select: { avatarUrl: true },
        });

        const oldAvatar = previousUser?.avatarUrl;

        try {
            processedImage = await sharp(file.buffer, {
                limitInputPixels: 16_000_000,
                failOn: 'warning',
            })
                .rotate()
                .resize(256, 256, { fit: 'cover' })
                .png()
                .toBuffer();
        } catch {
            throw new BadRequestException('Invalid or unsupported image');
        }

        const filename = `${randomUUID()}.png`;

        const uploadDir = resolve(process.env.AVATAR_UPLOAD_DIR ?? './uploads/avatars',);

        await mkdir(uploadDir, { recursive: true });

        const filePath = join(uploadDir, filename);

        await writeFile(filePath, processedImage, { flag: 'wx' });

        try {
            await this.prisma.user.update({
                where: { id: userId },
                data: { avatarUrl: filename },
            });
        } catch (error) {
            try {
                await unlink(filePath);
            } catch (cleanupError) {
                this.logger.error(
                    'Failed to remove new avatar',
                    cleanupError instanceof Error
                        ? cleanupError.stack
                        : String(cleanupError),
                );
            }

            if (hasPrismaCode(error, 'P2025')) {
                throw new NotFoundException('User not found');
            }

            throw error;
        }
        if (oldAvatar && oldAvatar !== 'default.png') {
            const oldFilePath = join(uploadDir, oldAvatar);
            try {
                await unlink(oldFilePath);
            } catch (error) {
                this.logger.warn(`Could not remove previous avatar: ${String(error)}`);
            }
        }

        return {
            avatarUrl: filename,
        };
    }

    async getAvatarFile(filename: string): Promise<StreamableFile> {
        const uploadDir = resolve(
            process.env.AVATAR_UPLOAD_DIR ?? './uploads/avatars',
        );

        const defaultAvatarPath = resolve(
            process.env.DEFAULT_AVATAR_PATH ?? './assets/avatars/default.png',
        );

        let filePath: string;

        if (filename === 'default.png') {
            filePath = defaultAvatarPath;
        } else {
            const isPng = filename.endsWith('.png');
            const uuid = filename.slice(0, -4);

            if (!isPng || !isUUID(uuid, '4')) {
                throw new BadRequestException('Invalid avatar filename');
            }
            filePath = join(uploadDir, filename);
        }

        let fileHandle;
        try {
            fileHandle = await open(filePath, 'r');
        } catch (error) {
            throw new NotFoundException('Avatar file not found');
        }

        const fileStream = fileHandle.createReadStream();
        return new StreamableFile(fileStream, {
            type: 'image/png',
        });
    }


}
