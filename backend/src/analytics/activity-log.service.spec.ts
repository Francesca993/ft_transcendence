import { EventBus } from '../events/event-bus.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import type { RealtimeService } from '../realtime/realtime.service.js';
import { ActivityLogService } from './activity-log.service.js';

const event = { name: 'project.created', payload: { actorId: 'u1', orgId: 'o1', entityId: 'p1' } } as const;

function setup(create: () => Promise<unknown>) {
  const emitToOrg = vi.fn();
  const service = new ActivityLogService(
    { activityLog: { create } } as unknown as PrismaService,
    new EventBus(),
    { emitToOrg } as unknown as RealtimeService,
  );
  return { service, emitToOrg };
}

describe('ActivityLogService', () => {
  it('tells the organization only once the row is written, and nothing about what happened', async () => {
    let written!: () => void;
    const { service, emitToOrg } = setup(() => new Promise<void>((resolve) => (written = resolve)));

    const recording = service.record(event);
    await Promise.resolve();
    expect(emitToOrg).not.toHaveBeenCalled();

    written();
    await recording;
    expect(emitToOrg).toHaveBeenCalledWith('o1', 'activity.recorded', { orgId: 'o1' });
  });

  it('says nothing when the row cannot be written', async () => {
    const { service, emitToOrg } = setup(() => Promise.reject(new Error('database down')));

    await expect(service.record(event)).rejects.toThrow('database down');
    expect(emitToOrg).not.toHaveBeenCalled();
  });
});
