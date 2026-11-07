import { type ExecutionContext, UnauthorizedException, createParamDecorator } from '@nestjs/common';
import type { AuthenticatedRequest } from '../types/authenticated-request.type.js';

// The id of the authenticated user. Only meaningful behind JwtAuthGuard, which is what sets request.user.
export const CurrentUser = createParamDecorator((_data: unknown, context: ExecutionContext): string => {
  const userId = context.switchToHttp().getRequest<AuthenticatedRequest>().user?.userId;
  if (!userId) throw new UnauthorizedException();
  return userId;
});
