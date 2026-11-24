import { Injectable, BadRequestException, ConflictException, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { OAuthProvider, Prisma } from '../../generated/prisma/client.js';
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
  ) { }

  // Cerca un account OAuth già collegato a un utente interno.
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

  // Genera il JWT della nostra applicazione.
  async issueAccessToken(
    userId: string,
  ): Promise<{ accessToken: string }> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true },
    });

    if (!user) {
      throw new UnauthorizedException('OAuth user no longer exists');
    }

    const accessToken = await this.jwt.signAsync({
      sub: userId,
    });

    return { accessToken };
  }

  // Identifica o crea l'utente OAuth e restituisce solo il suo ID.
  // Non genera il JWT.
  async resolveOAuthUserId(
    identity: VerifiedOAuthIdentity,
  ): Promise<string> {
    if (!identity.providerId.trim()) {
      throw new BadRequestException('Missing provider identity');
    }

    // 1. Controlla se l'identità OAuth è già collegata.
    const existingAccount = await this.findOAuthAccount(
      identity.provider,
      identity.providerId,
    );

    if (existingAccount) {
      return existingAccount.userId;
    }

    // 2. Per creare un nuovo utente è richiesta un'email attendibile.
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

    // 3. Non collega automaticamente account con la stessa email.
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

    // 4. Crea User e OAuthAccount in un'unica operazione.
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

      return user.id;
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        // Un'altra richiesta potrebbe aver creato il collegamento.
        const linkedAccount = await this.findOAuthAccount(
          identity.provider,
          identity.providerId,
        );

        if (linkedAccount) {
          return linkedAccount.userId;
        }

        throw new ConflictException({
          code: 'OAUTH_ACCOUNT_CONFLICT',
          message: 'Account already exists or conflicts',
        });
      }

      throw error;
    }
  }

  // Mantiene compatibile il precedente metodo di autenticazione.
  async authenticateOAuthUser(
    identity: VerifiedOAuthIdentity,
  ): Promise<{ accessToken: string }> {
    const userId = await this.resolveOAuthUserId(identity);

    return this.issueAccessToken(userId);
  }

  // Collega un account OAuth a un utente già autenticato.
  async linkOAuthAccount(
    userId: string,
    identity: VerifiedOAuthIdentity,
  ): Promise<void> {
    // L'utente locale deve essere già autenticato
    // e l'identità del provider deve essere stata verificata.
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
