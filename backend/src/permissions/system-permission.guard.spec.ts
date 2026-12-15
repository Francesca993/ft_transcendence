import { ForbiddenException, UnauthorizedException, type ExecutionContext } from '@nestjs/common';
import type { Reflector } from '@nestjs/core';
import type { PrismaService } from '../prisma/prisma.service.js';
import { SystemPermissionGuard } from './system-permission.guard.js';

const context = (request: object) =>
  ({
    getHandler: () => 'handler',
    getClass: () => 'class',
    switchToHttp: () => ({ getRequest: () => request }),
  }) as unknown as ExecutionContext;

describe('SystemPermissionGuard', () => {
  const findUnique = vi.fn();
  const getAllAndOverride = vi.fn();
  const guard = new SystemPermissionGuard(
    { getAllAndOverride } as unknown as Reflector,
    { user: { findUnique } } as unknown as PrismaService,
  );
  const request = { user: { userId: 'u1' } };

  beforeEach(() => {
    findUnique.mockReset();
    getAllAndOverride.mockReturnValue('user:list');
  });

  it('fails loudly when the route does not say which action it needs', async () => {
    getAllAndOverride.mockReturnValue(undefined);
    await expect(guard.canActivate(context(request))).rejects.toThrow('needs @SystemPermission');
  });

  it('answers 401 without a user, or when the account no longer exists', async () => {
    await expect(guard.canActivate(context({}))).rejects.toBeInstanceOf(UnauthorizedException);
    expect(findUnique).not.toHaveBeenCalled();

    findUnique.mockResolvedValue(null);
    await expect(guard.canActivate(context(request))).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('answers 403 INSUFFICIENT_ROLE to a USER', async () => {
    findUnique.mockResolvedValue({ systemRole: 'USER' });
    const error = await guard.canActivate(context(request)).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ForbiddenException);
    expect((error as ForbiddenException).getResponse()).toMatchObject({ code: 'INSUFFICIENT_ROLE' });
  });

  it('lets an ADMIN through, reading the role from the database', async () => {
    findUnique.mockResolvedValue({ systemRole: 'ADMIN' });
    await expect(guard.canActivate(context(request))).resolves.toBe(true);
    expect(findUnique).toHaveBeenCalledWith({ where: { id: 'u1' }, select: { systemRole: true } });
  });
});
