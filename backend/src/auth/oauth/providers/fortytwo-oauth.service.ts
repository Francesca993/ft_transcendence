
import { Injectable, BadGatewayException } from '@nestjs/common';
import { OAuthProvider } from '../../../generated/prisma/client.js';
import type { VerifiedOAuthIdentity } from '../oauth.service.js';

type FortyTwoTokenResponse = {
  access_token: string;
  token_type: string;
};

type FortyTwoProfile = {
  id: number;
  login: string;
  email: string | null;
  displayname: string | null;
};

@Injectable()
export class FortyTwoOAuthService {
  private readonly clientId: string;
  private readonly clientSecret: string;
  private readonly redirectUri: string;

  private readonly authorizeUrl = 'https://api.intra.42.fr/oauth/authorize';
  private readonly tokenUrl = 'https://api.intra.42.fr/oauth/token';
  private readonly profileUrl = 'https://api.intra.42.fr/v2/me';

  constructor() {
    const clientId = process.env.FORTYTWO_CLIENT_ID;
    const clientSecret = process.env.FORTYTWO_CLIENT_SECRET;
    const redirectUri = process.env.FORTYTWO_REDIRECT_URI;

    if (!clientId || !clientSecret || !redirectUri) {
      throw new Error('Missing 42 OAuth configuration');
    }

    this.clientId = clientId;
    this.clientSecret = clientSecret;
    this.redirectUri = redirectUri;
  }

  getAuthorizationUrl(state: string): string {
    if (!state) {
      throw new Error('OAuth state is required');
    }

    const url = new URL(this.authorizeUrl);

    url.searchParams.set('client_id', this.clientId);
    url.searchParams.set('redirect_uri', this.redirectUri);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('scope', 'public');
    url.searchParams.set('state', state);

    return url.toString();
  }

  async exchangeCodeForToken(code: string): Promise<string> {
    if (!code) {
      throw new BadGatewayException('Missing authorization code');
    }

    const body = new URLSearchParams({
      grant_type: 'authorization_code',
      client_id: this.clientId,
      client_secret: this.clientSecret,
      code,
      redirect_uri: this.redirectUri,
    });

    let response: Response;

    try {
      response = await fetch(this.tokenUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          Accept: 'application/json',
        },
        body: body.toString(),
        signal: AbortSignal.timeout(10000),
      });
    } catch {
      throw new BadGatewayException('Could not contact 42 authentication server');
    }

    if (!response.ok) {
      throw new BadGatewayException('42 rejected the authorization code');
    }

    let data: unknown;

    try {
      data = await response.json();
    } catch {
      throw new BadGatewayException('Invalid token response from 42');
    }

    if (
      !isRecord(data) ||
      typeof data.access_token !== 'string' ||
      !data.access_token ||
      typeof data.token_type !== 'string' ||
      data.token_type.toLowerCase() !== 'bearer'
    ) {
      throw new BadGatewayException('Invalid token response from 42');
    }

    const token: FortyTwoTokenResponse = {
      access_token: data.access_token,
      token_type: data.token_type,
    };

    return token.access_token;
  }

  async getUserProfile(accessToken: string): Promise<VerifiedOAuthIdentity> {
    let response: Response;

    try {
      response = await fetch(this.profileUrl, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(10000),
      });
    } catch {
      throw new BadGatewayException('Could not contact 42 API');
    }

    if (!response.ok) {
      throw new BadGatewayException('Could not retrieve 42 user profile');
    }

    let data: unknown;

    try {
      data = await response.json();
    } catch {
      throw new BadGatewayException('Invalid profile response from 42');
    }

    if (
      !isRecord(data) ||
      !Number.isSafeInteger(data.id) ||
      (data.id as number) <= 0 ||
      typeof data.login !== 'string' ||
      !data.login.trim() ||
      (data.email !== null && typeof data.email !== 'string') ||
      (data.displayname !== null && typeof data.displayname !== 'string')
    ) {
      throw new BadGatewayException('Invalid profile response from 42');
    }

    const profile = data as FortyTwoProfile;

    return {
      provider: OAuthProvider.FORTYTWO,
      providerId: String(profile.id),
      email: profile.email,
      emailVerified: true, // Scelta provvisoria: email accettata da 42, non verifica certificata
      displayName: profile.displayname || profile.login,
    };
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
