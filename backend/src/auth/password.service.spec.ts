
import { describe, expect, it } from 'vitest';
import { PasswordService } from './password.service.js';
import { PasswordPolicyService } from './password-policy.service.js';
import { BadRequestException } from '@nestjs/common';

describe('PasswordService', () => {
  const service = new PasswordService();

  it('accepts the correct password', async () => {
    const password = 'UnaPasswordDiProva123!';

    const storedHash = await service.hash(password);

    const result = await service.verify(password, storedHash);

    expect(result).toBe(true);
  }, 30000);
  it('rejects an incorrect password', async () => {
  const password = 'UnaPasswordDiProva123!';
  const storedHash = await service.hash(password);

  const result = await service.verify(
    'PasswordSbagliata!',
    storedHash,
  );

  expect(result).toBe(false);
}, 30000);
});

describe('stored password format', () => {
  const service = new PasswordService();

  it.each([
    '', 'plaintext', 'argon2$1$8$1$salt$hash',
    'scrypt$1$8$1$salt$hash',
    `scrypt$131072$8$1$${'z'.repeat(32)}$${'a'.repeat(128)}`,
    `scrypt$131072$8$1$${'a'.repeat(32)}$${'a'.repeat(126)}`,
  ])('rejects malformed or unsupported hashes without throwing: %s', async (hash) => {
    await expect(service.verify('password', hash)).resolves.toBe(false);
  });

  it('uses a fresh salt for the same password', async () => {
    const first = await service.hash('a long test password');
    const second = await service.hash('a long test password');
    expect(first).not.toBe(second);
    expect(first.split('$')[4]).not.toBe(second.split('$')[4]);
    expect(first).toMatch(/^scrypt\$131072\$8\$1\$[a-f0-9]{32}\$[a-f0-9]{128}$/);
  }, 30000);
});


describe('PasswordPolicyService', () => {
  const policy = new PasswordPolicyService();
  it.each(['passwordpassword', 'PASSWORDPASSWORD', '123456789012345', 'qwertyuiopasdfgh', 'x'.repeat(15)])(
    'rejects predictable passwords: %s', (password) => {
      expect(() => policy.validate(password)).toThrow(BadRequestException);
      try { policy.validate(password); } catch (error) {
        expect((error as BadRequestException).getResponse()).toMatchObject({ code: 'PASSWORD_TOO_WEAK' });
      }
    },
  );
  it('accepts the existing registration password', () => {
    expect(() => policy.validate('a long test password')).not.toThrow();
  });
});
