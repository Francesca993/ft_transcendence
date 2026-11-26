import { Controller, Get, HttpCode, HttpStatus, Post, Query, Res, Req, UseGuards, BadRequestException, UnauthorizedException, Body } from '@nestjs/common';
import { timingSafeEqual } from 'node:crypto';
import type { Request, Response } from 'express';
import { OAuthLoginCodeService } from './oauth-login-code.service.js';
import { OAuthOperation, OAuthProvider } from '../../generated/prisma/client.js';
import { JwtAuthGuard } from '../guards/jwt-auth.guard.js';
import type { AuthenticatedRequest } from '../types/authenticated-request.type.js';
import { ApiTags, ApiOperation, ApiResponse, ApiBody, ApiQuery, ApiBearerAuth, ApiCookieAuth } from '@nestjs/swagger';
import { OAuthService } from './oauth.service.js';
import { OAuthStateService } from './oauth-state.service.js';
import { GoogleOAuthService } from './providers/google-oauth.service.js';
import { FortyTwoOAuthService } from './providers/fortytwo-oauth.service.js';

@ApiTags('OAuth')
@Controller('auth/oauth')
export class OAuthController {
  constructor(
    private readonly fortyTwo: FortyTwoOAuthService,
    private readonly google: GoogleOAuthService,
    private readonly oauth: OAuthService,
    private readonly oauthState: OAuthStateService,
    private readonly oauthLoginCode: OAuthLoginCodeService,
  ) { }

  private setStateCookie(res: Response, state: string, provider = '42'): void {
    res.cookie('oauth_state', state, {
      httpOnly: true,
      secure: true,
      sameSite: 'lax',
      maxAge: 5 * 60 * 1000,
      path: `/api/auth/oauth/${provider}/callback`,
    });
  }

  private clearStateCookie(res: Response, provider = '42'): void {
    res.clearCookie('oauth_state', {
      httpOnly: true,
      secure: true,
      sameSite: 'lax',
      path: `/api/auth/oauth/${provider}/callback`,
    });
  }

  private readCookie(req: Request, name: string): string | undefined {
    const prefix = `${name}=`;

    const matches = req.headers.cookie
      ?.split(';')
      .map(part => part.trim())
      .filter(part => part.startsWith(prefix));

    if (matches?.length !== 1) {
      return undefined;
    }

    return matches[0]?.slice(prefix.length);
  }
  private setLoginCookie(res: Response, browserSecret: string): void {
    res.cookie('oauth_login_browser', browserSecret, {
      httpOnly: true,
      secure: true,
      sameSite: 'lax',
      maxAge: 60 * 1000,
      path: '/api/auth/oauth/exchange',
    });
  }

  private clearLoginCookie(res: Response): void {
    res.clearCookie('oauth_login_browser', {
      httpOnly: true,
      secure: true,
      sameSite: 'lax',
      path: '/api/auth/oauth/exchange',
    });
  }



  @Get('google')
  @ApiOperation({ summary: 'Avvia il login Google con OpenID Connect' })
  @ApiResponse({ status: 302, description: 'Redirect a Google con scope openid email profile.' })
  async startGoogleLogin(@Res() res: Response): Promise<void> {
    this.google.ensureConfigured();
    const state = await this.oauthState.create({
      provider: OAuthProvider.GOOGLE,
      operation: OAuthOperation.LOGIN,
    });
    this.setStateCookie(res, state, 'google');
    res.setHeader('Cache-Control', 'no-store');
    res.redirect(302, this.google.getAuthorizationUrl(state));
  }

  @Get('google/callback')
  @ApiOperation({ summary: 'Verifica Google e reindirizza ad Angular con un ticket monouso' })
  @ApiQuery({ name: 'code', required: false, type: String })
  @ApiQuery({ name: 'state', required: true, type: String })
  @ApiQuery({ name: 'error', required: false, type: String })
  @ApiCookieAuth('oauth_state')
  @ApiResponse({ status: 303, description: 'Redirect a /auth/callback?code=…; ticket valido 60 secondi.' })
  @ApiResponse({ status: 400, description: 'Parametri mancanti, autorizzazione negata o email non verificata.' })
  @ApiResponse({ status: 401, description: 'State o ID token non valido, scaduto o nonce errato.' })
  @ApiResponse({ status: 409, description: 'ACCOUNT_LINK_REQUIRED: email già presente, collegamento esplicito richiesto.' })
  @ApiResponse({ status: 502, description: 'Errore nello scambio del codice con Google.' })
  async googleCallback(
    @Query('code') code: unknown,
    @Query('state') state: unknown,
    @Query('error') error: unknown,
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Referrer-Policy', 'no-referrer');
    const savedState = this.readCookie(req, 'oauth_state');
    this.clearStateCookie(res, 'google');
    if (typeof state !== 'string' || !/^[0-9a-f]{64}$/.test(state) ||
        !savedState || !/^[0-9a-f]{64}$/.test(savedState) ||
        !timingSafeEqual(Buffer.from(state, 'hex'), Buffer.from(savedState, 'hex'))) {
      throw new UnauthorizedException('Invalid OAuth state');
    }
    const request = await this.oauthState.consume(state, OAuthProvider.GOOGLE);
    if (request.operation !== OAuthOperation.LOGIN || request.userId) {
      throw new UnauthorizedException('Invalid Google OAuth operation');
    }
    if (error !== undefined) {
      res.redirect(303, '/auth/callback?error=access_denied');
      return;
    }
    if (typeof code !== 'string' || !code) {
      throw new BadRequestException('Missing authorization code');
    }
    const identity = await this.google.verifyAuthorizationCode(code, state);
    const userId = await this.oauth.resolveOAuthUserId(identity);
    const ticket = await this.oauthLoginCode.create(userId);
    this.setLoginCookie(res, ticket.browserSecret);
    res.redirect(303, `/auth/callback?code=${encodeURIComponent(ticket.code)}`);
  }

  @ApiOperation({
    summary: 'Avvia il login con 42',
    description: 'Genera lo state OAuth e reindirizza il browser a 42.',
  })
  @ApiResponse({
    status: 302,
    description: 'Redirect verso la pagina di autorizzazione 42.',
  })
  @Get('42')
  async startFortyTwoLogin(@Res() res: Response): Promise<void> {
    const state = await this.oauthState.create({
      provider: OAuthProvider.FORTYTWO,
      operation: OAuthOperation.LOGIN,
    });

    const authorizationUrl = this.fortyTwo.getAuthorizationUrl(state);

    this.setStateCookie(res, state);
    res.redirect(302, authorizationUrl);
  }

  @ApiOperation({
    summary: 'Collega un account 42 all’utente autenticato',
    description: 'Richiede un JWT Bearer e restituisce l’URL di autorizzazione 42.',
  })
  @ApiBearerAuth()
  @ApiResponse({
    status: 200,
    description: 'URL per avviare il collegamento dell’account.',
    schema: {
      type: 'object',
      required: ['authorizationUrl'],
      properties: {
        authorizationUrl: {
          type: 'string',
          format: 'uri',
        },
      },
    },
  })
  @ApiResponse({
    status: 401,
    description: 'JWT mancante, scaduto o non valido.',
  })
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
      provider: OAuthProvider.FORTYTWO,
      operation: OAuthOperation.LINK,
      userId,
    });

    const authorizationUrl = this.fortyTwo.getAuthorizationUrl(state);

    this.setStateCookie(res, state);

    return { authorizationUrl };
  }

  @ApiOperation({
    summary: 'Gestisce il ritorno da OAuth 42',
    description:
      'Verifica code e state. Per LOGIN genera un codice temporaneo e reindirizza ad Angular. Per LINK completa il collegamento dell’account.',
  })
  @ApiQuery({
    name: 'code',
    required: true,
    type: String,
    description: 'Codice di autorizzazione restituito da 42.',
  })
  @ApiQuery({
    name: 'state',
    required: true,
    type: String,
    description: 'State OAuth da verificare.',
  })
  @ApiCookieAuth('oauth_state')
  @ApiResponse({
    status: 303,
    description: 'Redirect al frontend dopo il completamento.',
  })
  @ApiResponse({
    status: 400,
    description: 'Parametri OAuth mancanti o non validi.',
  })
  @ApiResponse({
    status: 401,
    description: 'State non valido, scaduto o già utilizzato.',
  })
  @ApiResponse({
    status: 409,
    description: 'Conflitto durante la creazione o il collegamento dell’account.',
  })
  @ApiResponse({
    status: 502,
    description: 'Errore nella comunicazione con 42.',
  })
  @Get('42/callback')
  async fortyTwoCallback(
    @Query('code') code: string,
    @Query('state') state: string,
    @Query('error') error: unknown,
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Referrer-Policy', 'no-referrer');

    const savedState = this.readCookie(req, 'oauth_state');

    this.clearStateCookie(res);

    const denied = error !== undefined;

    if (
      typeof state !== 'string' ||
      !state ||
      (!denied && (typeof code !== 'string' || !code))
    ) {
      throw new BadRequestException('Missing OAuth parameters');
    }

    if (
      !savedState ||
      !/^[0-9a-f]{64}$/.test(savedState) ||
      !/^[0-9a-f]{64}$/.test(state)
    ) {
      throw new UnauthorizedException('Invalid OAuth state');
    }

    if (
      !timingSafeEqual(
        Buffer.from(savedState, 'hex'),
        Buffer.from(state, 'hex'),
      )
    ) {
      throw new UnauthorizedException('Invalid OAuth state');
    }

    const oauthRequest = await this.oauthState.consume(state, OAuthProvider.FORTYTWO);

    if (denied) {
      res.redirect(303, '/auth/callback?error=access_denied');
      return;
    }

    const accessToken42 = await this.fortyTwo.exchangeCodeForToken(code);

    const identity = await this.fortyTwo.getUserProfile(accessToken42);

    if (oauthRequest.operation === OAuthOperation.LOGIN) {
      const userId = await this.oauth.resolveOAuthUserId(identity);

      const ticket = await this.oauthLoginCode.create(userId);

      this.setLoginCookie(res, ticket.browserSecret);

      res.redirect(
        303,
        `/auth/callback?code=${encodeURIComponent(ticket.code)}`,
      );
      return;
    }

    if (
      oauthRequest.operation === OAuthOperation.LINK &&
      oauthRequest.userId
    ) {
      await this.oauth.linkOAuthAccount(
        oauthRequest.userId,
        identity,
      );

      res.redirect(303, '/?oauth_link=success');
      return;
    }

    throw new BadRequestException('Invalid OAuth operation');
  }

  @ApiOperation({
    summary: 'Scambia il codice temporaneo OAuth con un JWT',
    description:
      'Verifica il codice temporaneo e il cookie del browser. Il codice può essere utilizzato una sola volta.',
  })
  @ApiCookieAuth('oauth_login_browser')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['code'],
      properties: {
        code: {
          type: 'string',
          description: 'Codice temporaneo ricevuto dal frontend.',
          pattern: '^[0-9a-f]{64}$',
        },
      },
    },
  })
  @ApiResponse({
    status: 200,
    description: 'Login completato. Restituisce il JWT dell’applicazione.',
    schema: {
      type: 'object',
      required: ['accessToken'],
      properties: {
        accessToken: {
          type: 'string',
        },
      },
    },
  })
  @ApiResponse({
    status: 401,
    description: 'Codice o cookie non valido, scaduto o già utilizzato.',
  })
  @Post('exchange')
  @HttpCode(HttpStatus.OK)
  async exchangeOAuthCode(
    @Body('code') code: unknown,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<{ accessToken: string }> {
    res.setHeader('Cache-Control', 'no-store');

    const browserSecret = this.readCookie(
      req,
      'oauth_login_browser',
    );

    this.clearLoginCookie(res);

    if (typeof code !== 'string' || !browserSecret) {
      throw new UnauthorizedException('Invalid OAuth login code');
    }

    const userId = await this.oauthLoginCode.consume(
      code,
      browserSecret,
    );

    return this.oauth.issueAccessToken(userId);
  }
}
