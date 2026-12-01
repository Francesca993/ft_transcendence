import 'reflect-metadata';
import type { AddressInfo } from 'node:net';
import { JwtService } from '@nestjs/jwt';
import { type Socket, io } from 'socket.io-client';
import { RealtimeService } from '../src/realtime/realtime.service.js';
import { type TestApp, type TestUser, startApp } from './support/http-app.js';

describe('realtime connection', () => {
  let t: TestApp;
  let url: string;
  let realtime: RealtimeService;
  let jwt: JwtService;
  const sockets: Socket[] = [];

  beforeAll(async () => {
    t = await startApp('realtime');
    await t.app.listen(0, '127.0.0.1');
    url = `http://127.0.0.1:${(t.app.getHttpServer().address() as AddressInfo).port}`;
    realtime = t.app.get(RealtimeService);
    jwt = t.app.get(JwtService, { strict: false });
  });

  afterEach(() => {
    for (const socket of sockets.splice(0)) socket.disconnect();
  });

  afterAll(async () => {
    await t?.close();
  });

  const open = (token?: unknown) => {
    const socket = io(url, { auth: { token }, transports: ['websocket'], reconnection: false, forceNew: true });
    sockets.push(socket);
    return socket;
  };

  const ready = (socket: Socket) =>
    new Promise<void>((resolve, reject) => {
      socket.once('ready', () => resolve());
      socket.once('connect_error', reject);
    });

  const closed = (socket: Socket) =>
    new Promise<string>((resolve) => socket.once('disconnect', (reason) => resolve(reason)));

  const received = (socket: Socket, event: string) => new Promise<unknown>((resolve) => socket.once(event, resolve));

  it('accepts a valid token, marks the user online and offline again when the socket closes', async () => {
    const user = await t.makeUser('online');
    const socket = open(user.token);
    await ready(socket);

    expect(realtime.isOnline(user.id)).toBe(true);
    socket.disconnect();
    await vi.waitFor(() => expect(realtime.isOnline(user.id)).toBe(false));
  });

  it.each([
    ['no token', undefined],
    ['an empty token', ''],
    ['a token that is not a string', 42],
    ['a forged token', 'not.a.token'],
  ])('closes a socket opened with %s', async (_, token) => {
    const socket = open(token);
    const unauthorized = received(socket, 'unauthorized');

    expect(await closed(socket)).toBe('io server disconnect');
    await unauthorized;
  });

  it('closes a socket opened with the token of a deleted account', async () => {
    const user = await t.makeUser('deleted');
    await t.prisma.user.delete({ where: { id: user.id } });
    const socket = open(user.token);

    expect(await closed(socket)).toBe('io server disconnect');
    expect(realtime.isOnline(user.id)).toBe(false);
  });

  it('closes the socket when its token expires', async () => {
    const user = await t.makeUser('expiring');
    const socket = open(await jwt.signAsync({ sub: user.id }, { expiresIn: '2s' }));
    await ready(socket);

    expect(await closed(socket)).toBe('io server disconnect');
    await vi.waitFor(() => expect(realtime.isOnline(user.id)).toBe(false));
  }, 10_000);

  it('keeps the user online while one of two tabs is open, and announces each change once', async () => {
    const user = await t.makeUser('tabs');
    const changes: boolean[] = [];
    realtime.onPresenceChange((userId, online) => {
      if (userId === user.id) changes.push(online);
    });
    const first = open(user.token);
    const second = open(user.token);
    await Promise.all([ready(first), ready(second)]);

    first.disconnect();
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(realtime.isOnline(user.id)).toBe(true);
    second.disconnect();

    await vi.waitFor(() => expect(changes).toEqual([true, false]));
  });

  it('delivers a message to every tab of the user and to nobody else', async () => {
    const target: TestUser = await t.makeUser('target');
    const other = await t.makeUser('other');
    const tabs = [open(target.token), open(target.token)];
    const stranger = open(other.token);
    await Promise.all([...tabs, stranger].map(ready));
    const leaked = vi.fn();
    stranger.on('friend.request', leaked);

    const deliveries = tabs.map((tab) => received(tab, 'friend.request'));
    realtime.emitToUser(target.id, 'friend.request', { from: other.id });

    expect(await Promise.all(deliveries)).toEqual([{ from: other.id }, { from: other.id }]);
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(leaked).not.toHaveBeenCalled();
  });

  it('does not leave a user online when the tab closes while the token is being checked', async () => {
    const user = await t.makeUser('hasty');
    const changes: boolean[] = [];
    realtime.onPresenceChange((userId, online) => {
      if (userId === user.id) changes.push(online);
    });

    for (let round = 0; round < 5; round += 1) {
      const socket = open(user.token);
      socket.once('connect', () => socket.disconnect());
      await closed(socket);
    }
    await new Promise((resolve) => setTimeout(resolve, 300));

    expect(realtime.isOnline(user.id)).toBe(false);
    expect(changes.length % 2).toBe(0);
  });
});
