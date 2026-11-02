import { BadRequestException } from '@nestjs/common';
import { createValidationPipe } from '../../common/pipes/validation.pipe.js';
import { RegisterDto } from './register.dto.js';

const valid = { email: 'user@example.com', password: 'a long test password', displayName: 'User' };
const validate = (value: object) => createValidationPipe().transform(value, { type: 'body', metatype: RegisterDto });

describe('registration input', () => {
  it('normalizes email and display name without changing the password', async () => {
    const result = await validate({ ...valid, email: ' USER@Example.com ', displayName: ' User ' });
    expect(result).toMatchObject({ ...valid });
  });

  it.each([
    { email: 'invalid' },
    { email: null },
    { password: 'short' },
    { password: 'x'.repeat(129) },
    { password: null },
    { displayName: '   ' },
    { displayName: 'x'.repeat(81) },
    { systemRole: 'ADMIN' },
    { passwordHash: 'injected' },
  ])('rejects invalid or server-controlled input: %j', async (override) => {
    await expect(validate({ ...valid, ...override })).rejects.toBeInstanceOf(BadRequestException);
  });
});
