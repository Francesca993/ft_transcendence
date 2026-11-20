import { Controller, Get, Post, Query, Res, Req, UseGuards, BadRequestException, UnauthorizedException, } from '@nestjs/common';
import { OAuthService } from './oauth.service.js';
import type { Request, Response } from 'express';
import { JwtAuthGuard } from '../guards/jwt-auth.guard.js';
import { FortyTwoOAuthService } from './providers/fortytwo-oauth.service.js';
import { randomBytes } from 'node:crypto';
import { timingSafeEqual } from 'node:crypto';


@Controller('auth/oauth')
export class OAuthController {
    constructor(
        private readonly fortyTwo: FortyTwoOAuthService,
        private readonly oauth: OAuthService,
    ) { }

    @Get('42')
    startFortyTwoLogin(@Res() res: Response): void {
        const state = randomBytes(32).toString('hex');

        res.cookie('oauth_state', state, {
            httpOnly: true,
            secure: true,
            sameSite: 'lax',
            maxAge: 5 * 60 * 1000,
            path: '/api/auth/oauth/42/callback',
        });

        const authorizationUrl = this.fortyTwo.getAuthorizationUrl(state);

        res.redirect(302, authorizationUrl);
    }

    @Get('42/callback')
    async fortyTwoCallback(
        @Query('code') code: string,
        @Query('state') state: string,
        @Req() req: Request,
        @Res({ passthrough: true }) res: Response,
    ): Promise<{ accessToken: string }> {
        const cookie = req.headers.cookie
            ?.split(';')
            .map(part => part.trim())
            .find(part => part.startsWith('oauth_state='));

        const savedState = cookie?.slice('oauth_state='.length);

        res.clearCookie('oauth_state', {
            httpOnly: true,
            secure: true,
            sameSite: 'lax',
            path: '/api/auth/oauth/42/callback',
        });

        if (!code || typeof code !== 'string' || !state || typeof state !== 'string') {
            throw new BadRequestException('Missing OAuth parameters');
        }

        if (!savedState || !/^[0-9a-f]{64}$/.test(savedState) || !/^[0-9a-f]{64}$/.test(state)) {
            throw new UnauthorizedException('Invalid OAuth state');
        }

        if (!timingSafeEqual(Buffer.from(savedState, 'hex'), Buffer.from(state, 'hex'))) {
            throw new UnauthorizedException('Invalid OAuth state');
        }

        const accessToken42 = await this.fortyTwo.exchangeCodeForToken(code);
        const identity = await this.fortyTwo.getUserProfile(accessToken42);

        return this.oauth.authenticateOAuthUser(identity);
    }

    @Post('42/link')
    startFortyTwoLink() {
        // Avvieremo il collegamento per utenti autenticati.
    }
}