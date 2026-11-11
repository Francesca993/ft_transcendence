import { UnauthorizedException, type ExecutionContext } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { JwtAuthGuard } from '../src/auth/guards/jwt-auth.guard.js';

// Real JWT signing and verification: no database, timers or network required.
describe('JwtAuthGuard', () => {
  const jwt = new JwtService({ secret: 'jwt-unit-test-secret-at-least-32-bytes' });
  const guard = new JwtAuthGuard(jwt);
  const context = (request: object) => ({
    switchToHttp: () => ({ getRequest: () => request }),
  }) as unknown as ExecutionContext;

  it('attaches only the verified subject to the request', async () => {
    const token = await jwt.signAsync({ sub: 'user-id', systemRole: 'ADMIN' });
    const request = { headers: { authorization: `Bearer ${token}` }, user: undefined };
    await expect(guard.canActivate(context(request))).resolves.toBe(true);
    expect(request.user).toEqual({ userId: 'user-id' });
  });

  it.each([undefined, '', 'Bearer', 'Bearer ', 'Basic token', 'Bearer fake-token', 'Bearer token extra']) (
    'rejects missing or malformed authorization: %s', async (authorization) => {
      const request = { headers: { authorization } };
      await expect(guard.canActivate(context(request))).rejects.toBeInstanceOf(UnauthorizedException);
      expect(request).not.toHaveProperty('user');
    },
  );

  it.each([{}, { sub: '' }, { sub: 42 }])('rejects signed payloads with an invalid subject: %j', async (payload) => {
    const token = await jwt.signAsync(payload);
    const request = { headers: { authorization: `Bearer ${token}` } };
    await expect(guard.canActivate(context(request))).rejects.toBeInstanceOf(UnauthorizedException);
    expect(request).not.toHaveProperty('user');
  });

  it.each([
    { expiresIn: -1 },
    { algorithm: 'HS384' as const },
    { secret: 'a-different-secret-at-least-32-bytes' },
  ])('rejects expired tokens, other algorithms and other signatures: %j', async (options) => {
    const token = await jwt.signAsync({ sub: 'user-id' }, options);
    const request = { headers: { authorization: `Bearer ${token}` } };
    await expect(guard.canActivate(context(request))).rejects.toBeInstanceOf(UnauthorizedException);
    expect(request).not.toHaveProperty('user');
  });
});
