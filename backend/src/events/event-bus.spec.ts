import { Logger } from '@nestjs/common';
import { EventBus } from './event-bus.js';

const created = { actorId: 'u1', orgId: 'o1', projectId: 'p1', entityId: 't1' };

describe('EventBus', () => {
  afterEach(() => { vi.restoreAllMocks(); });
  let bus: EventBus;
  let logged: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    bus = new EventBus();
    logged = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  });

  it('delivers the payload to every subscriber of that event and to no other', () => {
    const first = vi.fn();
    const second = vi.fn();
    const other = vi.fn();
    bus.on('task.created', first);
    bus.on('task.created', second);
    bus.on('task.deleted', other);

    bus.emit('task.created', created);

    expect(first).toHaveBeenCalledWith(created);
    expect(second).toHaveBeenCalledWith(created);
    expect(other).not.toHaveBeenCalled();
  });

  it('does nothing when nobody is subscribed', () => {
    expect(() => bus.emit('task.created', created)).not.toThrow();
  });

  it('logs a throwing handler without stopping the others or the emitter', () => {
    const after = vi.fn();
    bus.on('task.created', () => {
      throw new Error('boom');
    });
    bus.on('task.created', after);

    expect(() => bus.emit('task.created', created)).not.toThrow();
    expect(after).toHaveBeenCalledWith(created);
    return vi.waitFor(() => expect(logged).toHaveBeenCalledTimes(1));
  });

  it('logs a handler that rejects', () => {
    bus.on('member.added', () => Promise.reject(new Error('later')));

    bus.emit('member.added', { actorId: 'u1', orgId: 'o1', userId: 'u2' });

    return vi.waitFor(() => expect(logged).toHaveBeenCalledTimes(1));
  });

  it('delivers every event, with its name, to the subscribers of all of them', () => {
    const all = vi.fn();
    bus.onAny(all);

    bus.emit('task.created', created);
    bus.emit('member.added', { actorId: 'u1', orgId: 'o1', userId: 'u2' });

    expect(all).toHaveBeenCalledTimes(2);
    expect(all).toHaveBeenNthCalledWith(1, { name: 'task.created', payload: created });
    expect(all).toHaveBeenNthCalledWith(2, { name: 'member.added', payload: { actorId: 'u1', orgId: 'o1', userId: 'u2' } });
  });

  it('keeps the subscribers of one event and of all of them apart, and logs a failing one of all of them', () => {
    const specific = vi.fn();
    const after = vi.fn();
    const moved = { ...created, from: 'TODO', to: 'DONE', position: 0, version: 2 } as const;
    bus.on('task.moved', specific);
    bus.onAny(() => {
      throw new Error('boom');
    });
    bus.onAny(after);

    expect(() => bus.emit('task.moved', moved)).not.toThrow();

    expect(specific).toHaveBeenCalledWith(moved);
    expect(after).toHaveBeenCalledWith({ name: 'task.moved', payload: moved });
    return vi.waitFor(() => expect(logged).toHaveBeenCalledTimes(1));
  });
});
