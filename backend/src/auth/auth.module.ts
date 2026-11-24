import { Module } from '@nestjs/common';
import { UsersModule } from '../users/users.module.js';
import { OrganizationsModule } from '../organizations/organizations.module.js';
import { PrismaModule } from '../prisma/prisma.module.js';
import { OAuthService } from './oauth/oauth.service.js';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { PasswordService } from './password.service.js';
import { PasswordPolicyService } from './password-policy.service.js';
import { JwtSecurityModule } from './jwt-security.module.js';
import { OAuthController } from './oauth/oauth.controller.js';
import { GoogleOAuthService } from './oauth/providers/google-oauth.service.js';
import { FortyTwoOAuthService } from './oauth/providers/fortytwo-oauth.service.js';
import { OAuthStateService } from './oauth/oauth-state.service.js';
import { OAuthLoginCodeService } from './oauth/oauth-login-code.service.js';

@Module({
  imports: [
    UsersModule,
    OrganizationsModule,
    JwtSecurityModule,
    PrismaModule,
  ],
  controllers: [
    AuthController,
    OAuthController,
  ],
  providers: [
    AuthService,
    OAuthService,
    OAuthStateService,
    OAuthLoginCodeService,
    FortyTwoOAuthService,
    GoogleOAuthService,
    PasswordService,
    PasswordPolicyService,
  ],
})
export class AuthModule {}