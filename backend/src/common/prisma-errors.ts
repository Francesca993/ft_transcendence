import { Prisma } from '../generated/prisma/client.js';

export const hasPrismaCode = (error: unknown, code: string) =>
  error instanceof Prisma.PrismaClientKnownRequestError && error.code === code;
