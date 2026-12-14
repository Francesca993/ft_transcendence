import { FormControl } from '@angular/forms';
import { emailValidators } from './email-validators';

describe('emailValidators', () => {
  const valid = (email: string) => new FormControl(email, emailValidators).valid;

  it('accepts ordinary addresses', () => {
    expect(valid('mario@example.com')).toBe(true);
    expect(valid('mario.rossi+test@mail.example.it')).toBe(true);
  });

  it('refuses what the server refuses', () => {
    expect(valid('')).toBe(false);
    expect(valid('mario')).toBe(false);
    expect(valid('mario@example')).toBe(false);
    expect(valid('a@b')).toBe(false);
    expect(valid('a@b.c')).toBe(false);
    expect(valid('mario@example.')).toBe(false);
    expect(valid('mario rossi@example.com')).toBe(false);
    expect(valid(`${'a'.repeat(250)}@b.it`)).toBe(false);
  });
});
