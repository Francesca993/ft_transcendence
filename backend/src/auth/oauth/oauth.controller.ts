import { Controller, Get, Post, Query, Res, Req, UseGuards, BadRequestException, UnauthorizedException, } from '@nestjs/common';
import { timingSafeEqual } from 'node:crypto';
import type { Request, Response } from 'express';

import { OAuthOperation } from '../../generated/prisma/client.js';
import { JwtAuthGuard } from '../guards/jwt-auth.guard.js';
import type { AuthenticatedRequest } from '../types/authenticated-request.type.js';

import { OAuthService } from './oauth.service.js';
import { OAuthStateService } from './oauth-state.service.js';
import { FortyTwoOAuthService } from './providers/fortytwo-oauth.service.js';

type OAuthCallbackResult = { accessToken: string } | { linked: true };

@Controller('auth/oauth')
export class OAuthController {
    constructor(
        private readonly fortyTwo: FortyTwoOAuthService,
        private readonly oauth: OAuthService,
        private readonly oauthState: OAuthStateService,
    ) { }

    private setStateCookie(res: Response, state: string): void {
        res.cookie('oauth_state', state, {
            httpOnly: true,
            secure: true,
            sameSite: 'lax',
            maxAge: 5 * 60 * 1000,
            path: '/api/auth/oauth/42/callback',
        });
    }

    private clearStateCookie(res: Response): void {
        res.clearCookie('oauth_state', {
            httpOnly: true,
            secure: true,
            sameSite: 'lax',
            path: '/api/auth/oauth/42/callback',
        });
    }

    private readStateCookie(req: Request): string | undefined {
        const matches = req.headers.cookie
            ?.split(';')
            .map(part => part.trim())
            .filter(part => part.startsWith('oauth_state='));

        if (matches?.length !== 1) {
            return undefined;
        }

        return matches[0].slice('oauth_state='.length);
    }

    @Get('42')
    async startFortyTwoLogin(@Res() res: Response): Promise<void> {
        const state = await this.oauthState.create({
            operation: OAuthOperation.LOGIN,
        });

        const authorizationUrl = this.fortyTwo.getAuthorizationUrl(state);

        this.setStateCookie(res, state);
        res.redirect(302, authorizationUrl);
    }

    @Post('42/link')
    @HttpCode(HttpStatus.OK)
    @UseGuards(JwtAuthGuard)
    async startFortyTwoLink(
        @Req() req: AuthenticatedRequest,
        @Res({ passthrough: true }) res: Response,
    ): Promise<{ authorizationUrl: string }> {
        const userId = req.user?.userId;

        if (!userId) {
            throw new UnauthorizedException('Authentication required');
        }

        const state = await this.oauthState.create({
            operation: OAuthOperation.LINK,
            userId,
        });

        const authorizationUrl = this.fortyTwo.getAuthorizationUrl(state);

        this.setStateCookie(res, state);

        return { authorizationUrl };
    }

    @Get('42/callback')
    async fortyTwoCallback(
        @Query('code') code: string,
        @Query('state') state: string,
        @Req() req: Request,
        @Res({ passthrough: true }) res: Response,
    ): Promise<OAuthCallbackResult> {
        const savedState = this.readStateCookie(req);

        this.clearStateCookie(res);

        if (typeof code !== 'string' || !code || typeof state !== 'string' || !state) {
            throw new BadRequestException('Missing OAuth parameters');
        }

        if (
            !savedState ||
            !/^[0-9a-f]{64}$/.test(savedState) ||
            !/^[0-9a-f]{64}$/.test(state)
        ) {
            throw new UnauthorizedException('Invalid OAuth state');
        }

        if (!timingSafeEqual(Buffer.from(savedState, 'hex'), Buffer.from(state, 'hex'))) {
            throw new UnauthorizedException('Invalid OAuth state');
        }

        const oauthRequest = await this.oauthState.consume(state);

        const accessToken42 = await this.fortyTwo.exchangeCodeForToken(code);
        const identity = await this.fortyTwo.getUserProfile(accessToken42);

        if (oauthRequest.operation === OAuthOperation.LOGIN) {
            return this.oauth.authenticateOAuthUser(identity);
        }

        if (oauthRequest.operation === OAuthOperation.LINK && oauthRequest.userId) {
            await this.oauth.linkOAuthAccount(oauthRequest.userId, identity);
            return { linked: true };
        }

        throw new BadRequestException('Invalid OAuth operation');
    }
}
