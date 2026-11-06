import { CanActivate, ExecutionContext, Injectable, UnauthorizedException, } from '@nestjs/common';
import type { Request } from 'express';
import { JwtService } from '@nestjs/jwt';

type AuthenticatedRequest = Request & {
    user?: {
        userId: string;
    };
};
type AuthPayload = { sub: string; };

@Injectable()
export class JwtAuthGuard implements CanActivate {

    constructor(private readonly jwt: JwtService) { }

    async canActivate(context: ExecutionContext): Promise<boolean> {
        const request = context.switchToHttp().getRequest<AuthenticatedRequest>();

        const authorization = request.headers.authorization;
        if (!authorization) {
            throw new UnauthorizedException();
        }
        const parts = authorization.split(" ");
        const [type, token] = parts;

        if (parts.length !== 2 || type !== "Bearer" || !token) {
            throw new UnauthorizedException();
        }

        let payload: AuthPayload;

        try {
            payload = await this.jwt.verifyAsync<AuthPayload>(token, {
                algorithms: ['HS256'],
            });
        } catch {
            throw new UnauthorizedException();
        }
        if (typeof payload.sub !== 'string' || !payload.sub) {
            throw new UnauthorizedException();
        }
        request.user = {
            userId: payload.sub,
        };

        return true;
    }
}