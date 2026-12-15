import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  SetMetadata,
  UnauthorizedException,
  UseGuards,
  applyDecorators,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ApiForbiddenResponse } from '@nestjs/swagger';
import type { AuthenticatedRequest } from '../auth/types/authenticated-request.type.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { type SystemAction, canInSystem } from './permissions.matrix.js';

const SYSTEM_ACTION_KEY = 'systemAction';

@Injectable()
export class SystemPermissionGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const action = this.reflector.getAllAndOverride<SystemAction | undefined>(SYSTEM_ACTION_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!action) throw new Error('SystemPermissionGuard needs @SystemPermission(action) on the route');

    const userId = context.switchToHttp().getRequest<AuthenticatedRequest>().user?.userId;
    if (!userId) throw new UnauthorizedException();

    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { systemRole: true } });
    // The token is still valid, but the account was deleted.
    if (!user) throw new UnauthorizedException();
    if (!canInSystem(user.systemRole, action)) {
      throw new ForbiddenException({ code: 'INSUFFICIENT_ROLE', message: 'Your role does not allow this action' });
    }
    return true;
  }
}

export const SystemPermission = (action: SystemAction) =>
  applyDecorators(
    SetMetadata(SYSTEM_ACTION_KEY, action),
    UseGuards(SystemPermissionGuard),
    ApiForbiddenResponse({ description: 'The system role of the user does not allow this action (INSUFFICIENT_ROLE)' }),
  );
