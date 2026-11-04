
import { describe, expect, it } from 'vitest';
import { PasswordService } from './password.service.js';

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
