import type { JwtService } from '@nestjs/jwt';
import type { Server } from 'socket.io';
import { EventBus } from '../events/event-bus.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { RealtimeGateway } from './realtime.gateway.js';
import { RealtimeService } from './realtime.service.js';

describe('RealtimeGateway friendship events', () => {
  it('sends each friendship change only to the two users involved', () => {
    const events = new EventBus();
    const realtime = new RealtimeService(5_000);
    const emit = vi.fn();
    const to = vi.fn().mockReturnValue({ emit });
    const server = { to, on: vi.fn() } as unknown as Server;
    const gateway = new RealtimeGateway({} as JwtService, {} as PrismaService, realtime, events);
    gateway.afterInit(server);

    const payload = { actorId: 'u1', recipientId: 'u2', entityId: 'r1' };
    for (const name of ['friend.requested', 'friend.accepted', 'friend.cancelled', 'friend.rejected', 'friend.removed'] as const) {
      events.emit(name, payload);
      expect(to).toHaveBeenLastCalledWith(['user:u1', 'user:u2']);
      expect(emit).toHaveBeenLastCalledWith(name, payload);
    }
    expect(emit).toHaveBeenCalledTimes(5);
    realtime.onModuleDestroy();
  });
});
