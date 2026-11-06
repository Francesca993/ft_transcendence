import { ConflictException, Injectable } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';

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
}
