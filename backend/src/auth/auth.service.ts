import { Injectable } from '@nestjs/common';
import { UsersService } from '../users/users.service.js';
import type { RegisterDto } from './dto/register.dto.js';
import { PasswordService } from './password.service.js';
import { PasswordPolicyService } from './password-policy.service.js';

@Injectable()
export class AuthService {
  constructor(
    private readonly users: UsersService,
    private readonly passwords: PasswordService,
    private readonly passwordPolicy: PasswordPolicyService,
  ) {}

  async register(input: RegisterDto) {
    this.passwordPolicy.validate(input.password);
    
    const passwordHash = await this.passwords.hash(input.password);
    return this.users.createRegisteredUser({
      email: input.email,
      displayName: input.displayName,
      passwordHash,
    });
  }
}
