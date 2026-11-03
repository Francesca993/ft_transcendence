
import { Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';

import { UsersService } from '../users/users.service.js';
import type { RegisterDto } from './dto/register.dto.js';
import type { LoginDto } from './dto/login.dto.js';
import { PasswordService } from './password.service.js';
import { PasswordPolicyService } from './password-policy.service.js';

@Injectable()
export class AuthService {
  constructor(
    private readonly users: UsersService,
    private readonly passwords: PasswordService,
    private readonly passwordPolicy: PasswordPolicyService,
    private readonly jwt: JwtService,
  ) { }

  async register(input: RegisterDto) {
    this.passwordPolicy.validate(input.password);

    const passwordHash = await this.passwords.hash(input.password);

    return this.users.createRegisteredUser({
      email: input.email,
      displayName: input.displayName,
      passwordHash,
    });
  }

  async login(input: LoginDto): Promise<{ accessToken: string }> {
    const user = await this.users.findByEmailForAuth(input.email);

    if (!user || !user.passwordHash) {
      throw new UnauthorizedException('Invalid credentials');
    }

    const passwordIsValid = await this.passwords.verify(
      input.password,
      user.passwordHash,
    );

    if (!passwordIsValid) {
      throw new UnauthorizedException('Invalid credentials');
    }

    const accessToken = await this.jwt.signAsync({
      sub: user.id,
    });

    return { accessToken };
  }
}
