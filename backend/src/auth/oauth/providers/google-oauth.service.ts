import { BadGatewayException, Injectable, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { createHash, timingSafeEqual } from 'node:crypto';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { OAuthProvider } from '../../../generated/prisma/client.js';
import type { VerifiedOAuthIdentity } from '../oauth.service.js';

@Injectable()
export class GoogleOAuthService {
  private readonly keys = createRemoteJWKSet(new URL('https://www.googleapis.com/oauth2/v3/certs'));

  ensureConfigured(): void {
    if (!process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET || !process.env.GOOGLE_REDIRECT_URI) {
      throw new ServiceUnavailableException('Missing Google OAuth configuration');
    }
  }

  // Domain-separated derivation binds the nonce to the persisted, single-use state.
  // The raw state is random (256 bits); neither value needs another database column.
  private nonce(state: string): string {
    return createHash('sha256').update(`google-oidc-nonce:${state}`).digest('hex');
  }

  getAuthorizationUrl(state: string): string {
    this.ensureConfigured();
    const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
    url.search = new URLSearchParams({
      client_id: process.env.GOOGLE_CLIENT_ID!,
      redirect_uri: process.env.GOOGLE_REDIRECT_URI!,
      response_type: 'code',
      scope: 'openid email profile',
      state,
      nonce: this.nonce(state),
    }).toString();
    return url.toString();
  }

  async verifyAuthorizationCode(code: string, state: string): Promise<VerifiedOAuthIdentity> {
    this.ensureConfigured();
    let data: unknown;
    try {
      const response = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
        body: new URLSearchParams({
          grant_type: 'authorization_code',
          code,
          client_id: process.env.GOOGLE_CLIENT_ID!,
          client_secret: process.env.GOOGLE_CLIENT_SECRET!,
          redirect_uri: process.env.GOOGLE_REDIRECT_URI!,
        }),
        signal: AbortSignal.timeout(10000),
      });
      if (!response.ok) throw new Error('Token exchange rejected');
      data = await response.json();
    } catch {
      throw new BadGatewayException('Could not exchange Google authorization code');
    }
    if (typeof data !== 'object' || data === null || !('id_token' in data) || typeof data.id_token !== 'string') {
      throw new BadGatewayException('Missing Google ID token');
    }
    try {
      const { payload } = await jwtVerify(data.id_token, this.keys, {
        algorithms: ['RS256'],
        issuer: ['https://accounts.google.com', 'accounts.google.com'],
        audience: process.env.GOOGLE_CLIENT_ID!,
        requiredClaims: ['sub', 'exp', 'iat', 'nonce'],
      });
      const expectedNonce = this.nonce(state);
      if (typeof payload.nonce !== 'string' || !/^[0-9a-f]{64}$/.test(payload.nonce) ||
          !timingSafeEqual(Buffer.from(payload.nonce, 'hex'), Buffer.from(expectedNonce, 'hex')) ||
          !payload.sub?.trim() ||
          (payload.azp !== undefined && payload.azp !== process.env.GOOGLE_CLIENT_ID) ||
          (Array.isArray(payload.aud) && payload.aud.length > 1 && !payload.azp)) {
        throw new Error('Invalid identity claims');
      }
      return {
        provider: OAuthProvider.GOOGLE,
        providerId: payload.sub,
        email: typeof payload.email === 'string' ? payload.email : null,
        emailVerified: payload.email_verified === true,
        displayName: typeof payload.name === 'string' && payload.name.trim() ? payload.name : payload.sub,
      };
    } catch {
      throw new UnauthorizedException('Invalid Google ID token');
    }
  }
}
