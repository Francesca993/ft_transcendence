import { ConflictException, Injectable, BadRequestException, NotFoundException } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { UpdateProfileDto } from './dto/update-profile.dto.js';

@Injectable()
export class UsersService {
  constructor(private readonly prisma: PrismaService) { }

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
}
