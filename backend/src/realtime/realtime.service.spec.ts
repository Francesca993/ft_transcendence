import { Logger } from '@nestjs/common';
import type { Server } from 'socket.io';
import { MAX_CONNECTIONS_PER_USER, RealtimeService } from './realtime.service.js';

const DELAY = 5_000;

describe('RealtimeService', () => {
  let realtime: RealtimeService;
  let changes: [string, boolean][];

  beforeEach(() => {
    vi.useFakeTimers();
    realtime = new RealtimeService(DELAY);
    changes = [];
    realtime.onPresenceChange((userId, online) => void changes.push([userId, online]));
  });

  afterEach(() => {
    realtime.onModuleDestroy();
    vi.useRealTimers();
  });

  it('keeps a user online until the last of their tabs closes, and a little longer', async () => {
    realtime.admit('u1', 'tab-a');
    realtime.admit('u1', 'tab-b');
    realtime.disconnected('u1', 'tab-a');
    realtime.disconnected('u1', 'tab-b');
    await vi.advanceTimersByTimeAsync(DELAY - 1);
    expect(realtime.isOnline('u1')).toBe(true);

    await vi.advanceTimersByTimeAsync(1);

    expect(realtime.isOnline('u1')).toBe(false);
    expect(changes).toEqual([
      ['u1', true],
      ['u1', false],
    ]);
  });

  it('says nothing when the user comes back before the delay, as after a reload', async () => {
    realtime.admit('u1', 'tab-a');
    realtime.disconnected('u1', 'tab-a');
    await vi.advanceTimersByTimeAsync(DELAY / 2);
    realtime.admit('u1', 'tab-b');
    await vi.advanceTimersByTimeAsync(DELAY * 2);

    expect(realtime.isOnline('u1')).toBe(true);
    expect(changes).toEqual([['u1', true]]);
  });

  it('ignores a socket it does not know', async () => {
    realtime.admit('u1', 'tab-a');
    realtime.disconnected('u1', 'unknown');
    realtime.disconnected('u2', 'tab-a');
    await vi.advanceTimersByTimeAsync(DELAY);

    expect(realtime.isOnline('u1')).toBe(true);
    expect(changes).toEqual([['u1', true]]);
  });

  it('refuses a connection beyond the limit of a user without touching the others', () => {
    for (let tab = 0; tab < MAX_CONNECTIONS_PER_USER; tab += 1) expect(realtime.admit('u1', `tab-${tab}`)).toBe(true);

    expect(realtime.admit('u1', 'one-too-many')).toBe(false);
    expect(realtime.admit('u2', 'tab-0')).toBe(true);
    realtime.disconnected('u1', 'tab-0');
    expect(realtime.admit('u1', 'one-too-many')).toBe(true);
  });

  it('drops the pending announcements when the module stops', async () => {
    realtime.admit('u1', 'tab-a');
    realtime.disconnected('u1', 'tab-a');
    realtime.onModuleDestroy();
    await vi.advanceTimersByTimeAsync(DELAY);

    expect(changes).toEqual([['u1', true]]);
  });

  it('tells which of some users are online', () => {
    realtime.admit('u1', 'a');
    realtime.admit('u3', 'b');

    expect(realtime.onlineAmong(['u1', 'u2', 'u3'])).toEqual(['u1', 'u3']);
  });

  it('logs a failing listener and still calls the others', async () => {
    const logged = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const after = vi.fn();
    realtime.onPresenceChange(() => {
      throw new Error('boom');
    });
    realtime.onPresenceChange(after);

    realtime.admit('u1', 'a');
    await vi.advanceTimersByTimeAsync(0);

    expect(after).toHaveBeenCalledWith('u1', true);
    expect(logged).toHaveBeenCalledOnce();
    logged.mockRestore();
  });

  it('sends to the room of the user once a server is attached', () => {
    const emit = vi.fn();
    const to = vi.fn(() => ({ emit }));
    realtime.emitToUser('u1', 'before', {});

    realtime.attach({ to } as unknown as Server);
    realtime.emitToUser('u1', 'friend.request', { from: 'u2' });

    expect(to).toHaveBeenCalledWith('user:u1');
    expect(emit).toHaveBeenCalledWith('friend.request', { from: 'u2' });
  });
});
