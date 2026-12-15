import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { hasPrismaCode } from '../common/prisma-errors.js';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { ensureAnotherAdmin } from '../users/last-admin.js';
import type { ListUsersQueryDto } from './dto/list-users-query.dto.js';
import type { UpdateUserDto } from './dto/update-user.dto.js';

// What an admin sees of an account: never the password hash.
const adminUser = {
  id: true,
  email: true,
  displayName: true,
  avatarUrl: true,
  systemRole: true,
  preferredLanguage: true,
  createdAt: true,
} satisfies Prisma.UserSelect;

@Injectable()
export class AdminService {
  constructor(private readonly prisma: PrismaService) {}

  async listUsers(query: ListUsersQueryDto) {
    const where = this.matching(query.q);
    const [items, total] = await Promise.all([
      this.prisma.user.findMany({
        where,
        orderBy: [{ displayName: 'asc' }, { id: 'asc' }],
        skip: query.skip(),
        take: query.pageSize,
        select: adminUser,
      }),
      this.prisma.user.count({ where }),
    ]);
    return { items, page: query.page, pageSize: query.pageSize, total };
  }

  async updateUser(userId: string, { displayName, systemRole }: UpdateUserDto) {
    if (displayName === undefined && systemRole === undefined) {
      throw new BadRequestException('No fields to update');
    }
    try {
      return await this.prisma.$transaction(async (tx) => {
        if (systemRole === 'USER') await ensureAnotherAdmin(tx, userId);
        // Prisma leaves out the fields that are undefined.
        return tx.user.update({ where: { id: userId }, data: { displayName, systemRole }, select: adminUser });
      });
    } catch (error) {
      if (hasPrismaCode(error, 'P2025')) {
        throw new NotFoundException({ code: 'USER_NOT_FOUND', message: 'User not found' });
      }
      throw error;
    }
  }

  private matching(q: string | undefined): Prisma.UserWhereInput {
    if (!q) 
        return {};
    // In a LIKE search % and _ match anything: here they are normal characters.
    const contains = q.replace(/[\\%_]/g, '\\$&');
    return {
      OR: [{ displayName: { contains, mode: 'insensitive' } }, { email: { contains, mode: 'insensitive' } }],
    };
  }
}
