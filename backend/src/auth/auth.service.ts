import { Injectable } from '@nestjs/common';
import { UsersService } from '../users/users.service.js';
import type { RegisterDto } from './dto/register.dto.js';
import { PasswordService } from './password.service.js';

@Injectable()
export class AuthService {
  constructor(
    private readonly users: UsersService,
    private readonly passwords: PasswordService,
  ) {}

  async register(input: RegisterDto) {
    const passwordHash = await this.passwords.hash(input.password);
    return this.users.createRegisteredUser({
      email: input.email,
      displayName: input.displayName,
      passwordHash,
    });
  }
}
