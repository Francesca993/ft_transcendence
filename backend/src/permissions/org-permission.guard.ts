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
import { ApiForbiddenResponse, ApiNotFoundResponse } from '@nestjs/swagger';
import type { AuthenticatedRequest } from '../auth/types/authenticated-request.type.js';
import { organizationNotFound } from '../common/domain-errors.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { type OrgAction, canInOrg } from './permissions.matrix.js';

const ORG_ACTION_KEY = 'orgAction';

// Level 2 of the permissions of architettura.pdf: the role of the user in the organization of the route
// (:orgId) decides whether the action is allowed. A non-member gets "not found", so an organization
// cannot be discovered by guessing its id; a member whose role is too low gets "forbidden".
// Runs after JwtAuthGuard, which identifies the user: the module that uses it must import PrismaModule.
@Injectable()
export class OrgPermissionGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const action = this.reflector.getAllAndOverride<OrgAction | undefined>(ORG_ACTION_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!action) throw new Error('OrgPermissionGuard needs @OrgPermission(action) on the route');

    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const userId = request.user?.userId;
    if (!userId) throw new UnauthorizedException();

    const membership = await this.prisma.membership.findUnique({
      where: { userId_orgId: { userId, orgId: request.params['orgId'] as string } },
      select: { role: true },
    });
    if (!membership) throw organizationNotFound();
    if (!canInOrg(membership.role, action)) {
      throw new ForbiddenException({ code: 'INSUFFICIENT_ROLE', message: 'Your role does not allow this action' });
    }
    return true;
  }
}

// On a route with an :orgId parameter: only the roles that the matrix allows for `action` get through.
export const OrgPermission = (action: OrgAction) =>
  applyDecorators(
    SetMetadata(ORG_ACTION_KEY, action),
    UseGuards(OrgPermissionGuard),
    ApiForbiddenResponse({ description: 'The role of the user in the organization does not allow this action' }),
    ApiNotFoundResponse({ description: 'Organization not found, or the user is not a member of it' }),
  );
