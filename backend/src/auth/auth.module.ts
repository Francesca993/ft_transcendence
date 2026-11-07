import { Module } from '@nestjs/common';

import { UsersModule } from '../users/users.module.js';
import { OrganizationsModule } from '../organizations/organizations.module.js';

import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { PasswordService } from './password.service.js';
import { PasswordPolicyService } from './password-policy.service.js';
import { JwtSecurityModule } from './jwt-security.module.js';

@Module({
  imports: [
    UsersModule,
    OrganizationsModule,
    JwtSecurityModule,
  ],
  controllers: [AuthController],
  providers: [
    AuthService,
    PasswordService,
    PasswordPolicyService,
  ],
})
export class AuthModule {}