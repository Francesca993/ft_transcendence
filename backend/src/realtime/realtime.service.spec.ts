import { Logger } from '@nestjs/common';
import type { Server } from 'socket.io';
import { RealtimeService } from './realtime.service.js';

const settle = () => new Promise((resolve) => setImmediate(resolve));

describe('RealtimeService', () => {
  let realtime: RealtimeService;
  let changes: [string, boolean][];

  beforeEach(() => {
    realtime = new RealtimeService();
    changes = [];
    realtime.onPresenceChange((userId, online) => void changes.push([userId, online]));
  });

  it('keeps a user online until the last of their tabs closes', async () => {
    realtime.connected('u1', 'tab-a');
    realtime.connected('u1', 'tab-b');
    realtime.disconnected('u1', 'tab-a');
    expect(realtime.isOnline('u1')).toBe(true);

    realtime.disconnected('u1', 'tab-b');
    await settle();

    expect(realtime.isOnline('u1')).toBe(false);
    expect(changes).toEqual([
      ['u1', true],
      ['u1', false],
    ]);
  });

  it('ignores a socket it does not know', async () => {
    realtime.connected('u1', 'tab-a');
    realtime.disconnected('u1', 'unknown');
    realtime.disconnected('u2', 'tab-a');
    await settle();

    expect(realtime.isOnline('u1')).toBe(true);
    expect(changes).toEqual([['u1', true]]);
  });

  it('tells which of some users are online', () => {
    realtime.connected('u1', 'a');
    realtime.connected('u3', 'b');

    expect(realtime.onlineAmong(['u1', 'u2', 'u3'])).toEqual(['u1', 'u3']);
  });

  it('logs a failing listener and still calls the others', async () => {
    const logged = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const after = vi.fn();
    realtime.onPresenceChange(() => {
      throw new Error('boom');
    });
    realtime.onPresenceChange(after);

    realtime.connected('u1', 'a');
    await settle();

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
