import { Injectable, BadRequestException, ConflictException} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import {OAuthProvider, Prisma} from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';

export type VerifiedOAuthIdentity = {
  provider: OAuthProvider;
  providerId: string;
  email: string | null;
  emailVerified: boolean;
  displayName: string | null;
};

@Injectable()
export class OAuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
  ) {}

  async findOAuthAccount(
    provider: OAuthProvider,
    providerId: string,
  ) {
    return this.prisma.oAuthAccount.findUnique({
      where: {
        provider_providerId: {
          provider,
          providerId,
        },
      },
      select: {
        userId: true,
      },
    });
  }

  private async issueAccessToken(
    userId: string,
  ): Promise<{ accessToken: string }> {
    const accessToken = await this.jwt.signAsync({
      sub: userId,
    });

    return { accessToken };
  }

  async authenticateOAuthUser(
    identity: VerifiedOAuthIdentity,
  ): Promise<{ accessToken: string }> {
    if (!identity.providerId.trim()) {
      throw new BadRequestException('Missing provider identity');
    }

    // 1. Check whether this external identity is already linked.
    const existingAccount = await this.findOAuthAccount(
      identity.provider,
      identity.providerId,
    );

    if (existingAccount) {
      return this.issueAccessToken(existingAccount.userId);
    }

    // 2. A new local user requires a trustworthy email.
    if (!identity.email || !identity.emailVerified) {
      throw new BadRequestException({
        code: 'VERIFIED_EMAIL_REQUIRED',
        message: 'Email verification is required to register',
      });
    }

    const email = identity.email.trim().toLowerCase();

    if (!email || !identity.displayName?.trim()) {
      throw new BadRequestException(
        'Email and display name are required',
      );
    }

    // 3. Do not automatically link accounts by matching emails.
    const existingUser = await this.prisma.user.findUnique({
      where: { email },
      select: { id: true },
    });

    if (existingUser) {
      throw new ConflictException({
        code: 'ACCOUNT_LINK_REQUIRED',
        message: 'Sign in to link this external account',
      });
    }

    // 4. Create User and OAuthAccount atomically.
    try {
      const user = await this.prisma.user.create({
        data: {
          email,
          displayName: identity.displayName.trim(),
          systemRole: 'USER',
          oauthAccounts: {
            create: {
              provider: identity.provider,
              providerId: identity.providerId,
            },
          },
        },
        select: {
          id: true,
        },
      });

      return this.issueAccessToken(user.id);
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        // Another request may have created this link concurrently.
        const linkedAccount = await this.findOAuthAccount(
          identity.provider,
          identity.providerId,
        );

        if (linkedAccount) {
          return this.issueAccessToken(linkedAccount.userId);
        }

        throw new ConflictException({
          code: 'OAUTH_ACCOUNT_CONFLICT',
          message: 'Account already exists or conflicts',
        });
      }

      throw error;
    }
  }

  async linkOAuthAccount(
    userId: string,
    identity: VerifiedOAuthIdentity,
  ): Promise<void> {
    // This method must only be called after independently
    // authenticating the local user and verifying the provider.
    if (!identity.providerId.trim()) {
      throw new BadRequestException('Missing provider identity');
    }

    const existingAccount = await this.findOAuthAccount(
      identity.provider,
      identity.providerId,
    );

    if (existingAccount) {
      if (existingAccount.userId === userId) {
        return;
      }

      throw new ConflictException({
        code: 'OAUTH_IDENTITY_ALREADY_LINKED',
        message: 'External identity belongs to another account',
      });
    }

    const sameProvider = await this.prisma.oAuthAccount.findUnique({
      where: {
        userId_provider: {
          userId,
          provider: identity.provider,
        },
      },
      select: { id: true },
    });

    if (sameProvider) {
      throw new ConflictException({
        code: 'OAUTH_PROVIDER_ALREADY_LINKED',
        message: 'Provider already linked to this user',
      });
    }

    try {
      await this.prisma.oAuthAccount.create({
        data: {
          userId,
          provider: identity.provider,
          providerId: identity.providerId,
        },
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException({
          code: 'OAUTH_LINK_CONFLICT',
          message: 'External account link conflicts',
        });
      }

      throw error;
    }
  }
}


