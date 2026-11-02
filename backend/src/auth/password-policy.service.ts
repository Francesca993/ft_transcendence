import { BadRequestException, Injectable } from '@nestjs/common';

const BLOCKED_PASSWORDS = new Set([
  'passwordpassword',
  '123456789012345',
  'qwertyuiopasdfgh',
]);

@Injectable()
export class PasswordPolicyService {
  validate(password: string): void {
    const isRepeatedCharacter = /^(.)\1+$/u.test(password);
    const isBlocked = BLOCKED_PASSWORDS.has(password.toLowerCase());

    if (isRepeatedCharacter || isBlocked) {
      throw new BadRequestException({
        code: 'PASSWORD_TOO_WEAK',
        message: 'Choose a less predictable password',
      });
    }
  }
}