import { ConflictException } from '@nestjs/common';
import type { Prisma } from '../generated/prisma/client.js';

export async function ensureAnotherAdmin(tx: Prisma.TransactionClient, userId: string): Promise<void> {
  const admins = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM "User" WHERE "systemRole" = 'ADMIN' ORDER BY id FOR UPDATE
  `;
  if (admins.length === 1 && admins[0].id === userId) {
    throw new ConflictException({ code: 'LAST_ADMIN', message: 'There must be at least one system administrator' });
  }
}
