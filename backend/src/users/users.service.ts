import { ConflictException, Injectable, BadRequestException, NotFoundException, Logger, } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { RealtimeService } from '../realtime/realtime.service.js';
import { UpdateProfileDto } from './dto/update-profile.dto.js';
import { unlink } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { isUUID } from 'class-validator';
import { ensureAnotherAdmin } from './last-admin.js';


@Injectable()
export class UsersService {

  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeService,
  ) { }

  private readonly logger = new Logger(UsersService.name);

  async createRegisteredUser(data: { email: string; displayName: string; passwordHash: string }) {
    try {
      return await this.prisma.user.create({
        data: { ...data, systemRole: 'USER' },
        // An allowlist prevents password hashes from reaching the API response.
        select: {
          id: true,
          email: true,
          displayName: true,
          avatarUrl: true,
          systemRole: true,
          preferredLanguage: true,
          createdAt: true,
        },
      });
    } catch (error) {
      // The database constraint also handles simultaneous registrations with the same email.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException({ code: 'EMAIL_ALREADY_EXISTS', message: 'Email already registered' });
      }
      throw error;
    }
  }

  async findByEmailForAuth(email: string) {
    const user = await this.prisma.user.findUnique({
      where: {
        email,
      },
      select: {
        id: true,
        email: true,
        passwordHash: true,
      },
    });

    return user;
  }

  async findByIdForProfile(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: {
        id: userId,
      },
      select: {
        id: true,
        email: true,
        displayName: true,
        avatarUrl: true,
        systemRole: true,
        preferredLanguage: true,
        createdAt: true,
      },
    });
    return user;
  }


  async updateProfile(userId: string, input: UpdateProfileDto) {
    const { displayName, preferredLanguage } = input;

    if (
      displayName === undefined &&
      preferredLanguage === undefined
    ) {
      throw new BadRequestException('No fields to update');
    }

    try {
      return await this.prisma.user.update({
        where: {
          id: userId,
        },
        data: {
          ...(displayName !== undefined ? { displayName } : {}),
          ...(preferredLanguage !== undefined ? { preferredLanguage } : {}),
        },
        select: {
          id: true,
          email: true,
          displayName: true,
          avatarUrl: true,
          systemRole: true,
          preferredLanguage: true,
          createdAt: true,
        },
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2025'
      ) {
        throw new NotFoundException('User not found');
      }

      throw error;
    }
  }

  async getAvatar(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { avatarUrl: true },
    });

    if (!user) {
      throw new NotFoundException('User not found');
    }
    let filename: string;

    if (!user.avatarUrl) {
      filename = 'default.png';
    } else {
      filename = user.avatarUrl;
    }
    return filename;
  }



  async deleteUser(userId: string): Promise<void> {

    const avatarFilename = await this.prisma.$transaction(
      async (tx) => {
        
        // L'ultimo amministratore di sistema non si può eliminare.
        await ensureAnotherAdmin(tx, userId);

        // Blocca l'utente durante la transazione.
        const users = await tx.$queryRaw<{ id: string }[]>`
        SELECT id
        FROM "User"
        WHERE id = ${userId}
        FOR UPDATE
      `;

        if (users.length === 0) {
          throw new NotFoundException('User not found');
        }

        // Recupera tutte le organizzazioni dell'utente.
        const memberships = await tx.membership.findMany({
          where: { userId },
          select: { orgId: true },
          orderBy: { orgId: 'asc' },
        });

        // Blocca le organizzazioni in ordine.
        for (const membership of memberships) {
          await tx.$queryRaw`
          SELECT id
          FROM "Organization"
          WHERE id = ${membership.orgId}
          FOR UPDATE
        `;
        }

        // Rilegge le membership dopo i lock.
        const moderatedOrganizations =
          await tx.membership.findMany({
            where: {
              userId,
              role: 'MODERATOR',
            },
            select: {
              orgId: true,
            },
          });

        // Controlla che non sia l'ultimo moderatore.
        for (const membership of moderatedOrganizations) {

          const moderators = await tx.membership.count({
            where: {
              orgId: membership.orgId,
              role: 'MODERATOR',
            },
          });

          if (moderators <= 1) {
            throw new ConflictException({
              code: 'LAST_MODERATOR',
              message:
                'Transfer the moderator role before deleting your account',
            });
          }
        }

        // Elimina l'utente dal database.
        // Prisma restituisce il nome dell'avatar.
        const deletedUser = await tx.user.delete({
          where: { id: userId },
          select: {
            avatarUrl: true,
          },
        });

        return deletedUser.avatarUrl;
      },
    );

    this.realtime.disconnectUser(userId);

    // La transazione è terminata ed eliminiamo l'avatar dal filesystem.

    if (avatarFilename === 'default.png') {
      return;
    }

    // Valida il filename prima di costruire il percorso.
    const avatarId = avatarFilename.endsWith('.png')
      ? avatarFilename.slice(0, -4)
      : '';

    if (!isUUID(avatarId, '4')) {
      this.logger.warn(
        `Avatar cleanup skipped: invalid filename for user ${userId}`,
      );
      return;
    }

    const uploadDir = resolve(
      process.env.AVATAR_UPLOAD_DIR ?? './uploads/avatars',
    );

    const filePath = join(uploadDir, avatarFilename);

    try {
      await unlink(filePath);
    } catch (error) {
      this.logger.warn(
        `Could not delete avatar for user ${userId}: ${String(error)}`,
      );
    }
  }

  searchUsers(userId: string, q: string) {
    const isEmailSearch = q.includes('@');
    const nameSearch = q.replace(/[\\%_]/g, '\\$&');

    return this.prisma.user.findMany({
      where: {
        id: { not: userId },
        ...(isEmailSearch
          ? { email: q.toLowerCase() }
          : {
            displayName: {
              contains: nameSearch,
              mode: 'insensitive',
            },
          }),
      },
      orderBy: [{ displayName: 'asc' }, { id: 'asc' }],
      take: 20,
      select: {
        id: true,
        displayName: true,
        avatarUrl: true,
      },
    });
  }


}
