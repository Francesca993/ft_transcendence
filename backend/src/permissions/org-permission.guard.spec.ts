import { ForbiddenException, NotFoundException, UnauthorizedException, type ExecutionContext } from '@nestjs/common';
import type { Reflector } from '@nestjs/core';
import type { PrismaService } from '../prisma/prisma.service.js';
import type { OrgAction } from './permissions.matrix.js';
import { OrgPermissionGuard } from './org-permission.guard.js';

const context = (request: object) =>
  ({
    getHandler: () => 'handler',
    getClass: () => 'class',
    switchToHttp: () => ({ getRequest: () => request }),
  }) as unknown as ExecutionContext;

const codeOf = (error: unknown) => (error as { getResponse: () => { code: string } }).getResponse().code;

describe('OrgPermissionGuard', () => {
  const findUnique = vi.fn();
  const getAllAndOverride = vi.fn();
  const guard = new OrgPermissionGuard(
    { getAllAndOverride } as unknown as Reflector,
    { membership: { findUnique } } as unknown as PrismaService,
  );
  const request = { user: { userId: 'u1' }, params: { orgId: 'o1' } };
  const needs = (action: OrgAction | undefined) => getAllAndOverride.mockReturnValue(action);

  beforeEach(() => {
    findUnique.mockReset();
    needs('organization:update');
  });

  it('fails loudly when the route does not say which action it needs', async () => {
    needs(undefined);
    await expect(guard.canActivate(context(request))).rejects.toThrow('needs @OrgPermission');
  });

  it('answers 401 when no user was identified before it', async () => {
    await expect(guard.canActivate(context({ params: { orgId: 'o1' } }))).rejects.toBeInstanceOf(UnauthorizedException);
    expect(findUnique).not.toHaveBeenCalled();
  });

  it('answers 404 ORGANIZATION_NOT_FOUND to someone who is not a member', async () => {
    findUnique.mockResolvedValue(null);
    const error = await guard.canActivate(context(request)).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(NotFoundException);
    expect(codeOf(error)).toBe('ORGANIZATION_NOT_FOUND');
    expect(findUnique).toHaveBeenCalledWith({ where: { userId_orgId: { userId: 'u1', orgId: 'o1' } }, select: { role: true } });
  });

  it('answers 403 INSUFFICIENT_ROLE to a member whose role the matrix does not allow', async () => {
    findUnique.mockResolvedValue({ role: 'MEMBER' });
    const error = await guard.canActivate(context(request)).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ForbiddenException);
    expect(codeOf(error)).toBe('INSUFFICIENT_ROLE');
  });

  it('lets through a role the matrix allows, and a read for every role', async () => {
    findUnique.mockResolvedValue({ role: 'MODERATOR' });
    await expect(guard.canActivate(context(request))).resolves.toBe(true);

    needs('organization:read');
    findUnique.mockResolvedValue({ role: 'GUEST' });
    await expect(guard.canActivate(context(request))).resolves.toBe(true);
  });
});
