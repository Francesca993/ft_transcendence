import 'reflect-metadata';
import { AdminSeedService } from '../src/admin/admin-seed.service.js';
import { type TestApp, type TestUser, startApp } from './support/http-app.js';

// The rules on the last admin look at the whole table: no other test file may create admins.
describe('/api/admin/users', () => {
  let t: TestApp;
  let admin: TestUser;
  let plain: TestUser;
  let count = 0;

  beforeAll(async () => {
    t = await startApp('admin');
  });

  beforeEach(async () => {
    count++;
    admin = await t.makeUser(`boss${count}`);
    plain = await t.makeUser(`plain${count}`);
    await promote(admin);
  });

  afterEach(async () => {
    await t.prisma.user.deleteMany({ where: { systemRole: 'ADMIN' } });
  });

  afterAll(async () => {
    await t?.close();
  });

  const promote = (user: TestUser) =>
    t.prisma.user.update({ where: { id: user.id }, data: { systemRole: 'ADMIN' } });
  const find = (user: TestUser) => t.prisma.user.findUnique({ where: { id: user.id } });
  const list = (query: object) => t.api().get('/api/admin/users').set(t.as(admin)).query(query);
  const patch = (user: TestUser, body: object, as = admin) =>
    t.api().patch(`/api/admin/users/${user.id}`).set(t.as(as)).send(body);
  const remove = (user: TestUser, as = admin) => t.api().delete(`/api/admin/users/${user.id}`).set(t.as(as));

  it('is closed to visitors, to users who are not admins and to deleted accounts', async () => {
    await t.api().get('/api/admin/users').expect(401);

    const answers = [
      await t.api().get('/api/admin/users').set(t.as(plain)),
      await patch(admin, { displayName: 'Hacked' }, plain),
      await patch(plain, { systemRole: 'ADMIN' }, plain),
      await remove(admin, plain),
    ];
    for (const { status, body } of answers) {
      expect(status).toBe(403);
      expect(body.code).toBe('INSUFFICIENT_ROLE');
    }
    expect((await find(plain))?.systemRole).toBe('USER');

    await remove(plain).expect(204);
    await t.api().get('/api/admin/users').set(t.as(plain)).expect(401);
  });

  it('lists the users in pages and searches part of the name or of the email', async () => {
    const tag = `tag${Date.now()}`; // only these three users contain it
    const [c, a, b] = [await t.makeUser(`${tag}-x`), await t.makeUser(`${tag}-y`), await t.makeUser('z')];
    await t.prisma.user.update({ where: { id: c.id }, data: { displayName: 'Carla' } });
    await t.prisma.user.update({ where: { id: a.id }, data: { displayName: 'Ada' } });
    await t.prisma.user.update({ where: { id: b.id }, data: { displayName: `Bruno ${tag.toUpperCase()}` } });

    const first = (await list({ q: tag, page: 1, pageSize: 2 }).expect(200)).body;
    expect(first).toMatchObject({ page: 1, pageSize: 2, total: 3 });
    expect(first.items.map((user: { id: string }) => user.id)).toEqual([a.id, b.id]);
    expect(Object.keys(first.items[0]).sort((x, y) => x.localeCompare(y))).toEqual([
      'avatarUrl', 'createdAt', 'displayName', 'email', 'id', 'preferredLanguage', 'systemRole',
    ]);
    const second = (await list({ q: tag, page: 2, pageSize: 2 }).expect(200)).body;
    expect(second.items.map((user: { id: string }) => user.id)).toEqual([c.id]);

    // % is a normal character, not "anything".
    expect((await list({ q: `${tag}%` }).expect(200)).body.total).toBe(0);
    expect((await list({}).expect(200)).body.total).toBeGreaterThanOrEqual(5);
  });

  it('refuses an invalid query or body', async () => {
    for (const query of [{ page: 0 }, { pageSize: 101 }, { q: 'x'.repeat(255) }]) {
      expect((await list(query).expect(400)).body.code).toBe('VALIDATION_ERROR');
    }
    for (const body of [
      { displayName: '   ' },
      { displayName: 'x'.repeat(81) },
      { displayName: null },
      { systemRole: 'OWNER' },
      { systemRole: null },
      { email: 'other@example.com' },
      { passwordHash: 'injected' },
    ]) {
      expect((await patch(plain, body).expect(400)).body.code).toBe('VALIDATION_ERROR');
    }
    await patch(plain, {}).expect(400);
  });

  it('changes the name and the role, which counts from the next request', async () => {
    const { body } = await patch(plain, { displayName: '  New name ', systemRole: 'ADMIN' }).expect(200);
    expect(body).toMatchObject({ id: plain.id, displayName: 'New name', systemRole: 'ADMIN' });
    expect(body).not.toHaveProperty('passwordHash');
    await t.api().get('/api/admin/users').set(t.as(plain)).expect(200);

    await patch(plain, { systemRole: 'USER' }).expect(200);
    await t.api().get('/api/admin/users').set(t.as(plain)).expect(403);
    expect((await find(plain))?.displayName).toBe('New name');
  });

  it('answers 404 for a user that does not exist', async () => {
    const nobody = { id: '00000000-0000-4000-8000-000000000000', token: '' };
    expect((await patch(nobody, { displayName: 'X' }).expect(404)).body.code).toBe('USER_NOT_FOUND');
    await remove(nobody).expect(404);
  });

  it('deletes a user, but not the only moderator of an organization', async () => {
    await remove(plain).expect(204);
    expect(await find(plain)).toBeNull();

    const moderator = await t.makeUser('moderator');
    await t.makeOrg('moderated', [{ user: moderator, role: 'MODERATOR' }]);
    expect((await remove(moderator).expect(409)).body.code).toBe('LAST_MODERATOR');
    expect(await find(moderator)).not.toBeNull();
  });

  it('always keeps one admin, also when the account is deleted from the profile', async () => {
    expect((await patch(admin, { systemRole: 'USER' }).expect(409)).body.code).toBe('LAST_ADMIN');
    expect((await remove(admin).expect(409)).body.code).toBe('LAST_ADMIN');
    const own = await t.api().delete('/api/users/me').set(t.as(admin)).expect(409);
    expect(own.body.code).toBe('LAST_ADMIN');

    await patch(admin, { displayName: 'Still admin' }).expect(200);
    expect((await find(admin))?.systemRole).toBe('ADMIN');
  });

  it.each(['demote', 'delete'])('keeps one admin when two of them %s each other together', async (how) => {
    const act = (target: TestUser, as: TestUser) =>
      how === 'demote' ? patch(target, { systemRole: 'USER' }, as) : remove(target, as);
    for (let round = 0; round < 5; round++) {
      const other = await t.makeUser(`${how}${round}`);
      await promote(other);
      await Promise.all([act(other, admin), act(admin, other)]);
      const left = await t.prisma.user.findMany({ where: { systemRole: 'ADMIN' } });
      expect(left).toHaveLength(1);
      admin = left[0].id === admin.id ? admin : other;
    }
  });

  describe('first admin from the environment', () => {
    const password = 'a long admin password';
    const email = () => `${admin.id}-seed@example.com`;
    const seed = (values: { email?: string; password?: string }) => {
      vi.stubEnv('ADMIN_EMAIL', values.email);
      vi.stubEnv('ADMIN_PASSWORD', values.password);
      return t.app.get(AdminSeedService).run();
    };
    const admins = () => t.prisma.user.count({ where: { systemRole: 'ADMIN' } });

    afterEach(() => {
      vi.unstubAllEnvs();
    });

    it('creates an account that can log in, only once', async () => {
      await t.prisma.user.delete({ where: { id: admin.id } });
      await seed({ email: ` ${email().toUpperCase()} `, password });
      const { body } = await t.api().post('/api/auth/login').send({ email: email(), password }).expect(200);
      await t.api().get('/api/admin/users').set('authorization', `Bearer ${body.accessToken}`).expect(200);

      await seed({ email: `second-${email()}`, password });
      expect(await admins()).toBe(1);
    });

    it('does nothing without the variables and refuses values that could not log in', async () => {
      await t.prisma.user.delete({ where: { id: admin.id } });
      await seed({});
      await expect(seed({ email: email(), password: 'short' })).rejects.toThrow('ADMIN_PASSWORD');
      await expect(seed({ email: 'not-an-email', password })).rejects.toThrow('ADMIN_EMAIL');
      expect(await admins()).toBe(0);
    });

    it('does not promote somebody who already registered with that email', async () => {
      await t.prisma.user.delete({ where: { id: admin.id } });
      const { email: taken } = (await find(plain))!;
      await seed({ email: taken, password });
      expect((await find(plain))?.systemRole).toBe('USER');
      expect(await admins()).toBe(0);
    });
  });
});
