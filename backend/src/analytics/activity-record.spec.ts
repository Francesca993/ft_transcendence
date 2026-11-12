import type { DomainEvent } from '../events/domain-events.js';
import { toActivityRecord } from './activity-record.js';

const base = { actorId: 'u1', orgId: 'o1' };

describe('toActivityRecord', () => {
  it('turns an entity event into who, where, what and which one, without details', () => {
    expect(toActivityRecord({ name: 'project.created', payload: { ...base, entityId: 'p1' } })).toEqual({
      userId: 'u1',
      orgId: 'o1',
      entityType: 'project',
      action: 'created',
      entityId: 'p1',
      details: undefined,
    });
  });

  it('keeps what an event carries beyond the common data in details', () => {
    const assigned: DomainEvent = { name: 'task.assigned', payload: { ...base, entityId: 't1', assigneeId: 'u2' } };
    const moved: DomainEvent = { name: 'task.moved', payload: { ...base, entityId: 't1', from: 'TODO', to: 'DONE' } };

    expect(toActivityRecord(assigned)).toMatchObject({ entityType: 'task', action: 'assigned', entityId: 't1', details: { assigneeId: 'u2' } });
    expect(toActivityRecord(moved)).toMatchObject({ entityType: 'task', action: 'moved', entityId: 't1', details: { from: 'TODO', to: 'DONE' } });
  });

  it('logs a member event on the user it is about, who is not the actor', () => {
    const record = toActivityRecord({ name: 'member.removed', payload: { ...base, userId: 'u9' } });

    expect(record).toEqual({ userId: 'u1', orgId: 'o1', entityType: 'member', action: 'removed', entityId: 'u9', details: undefined });
  });

  it('refuses an event that says nothing about what it is about', () => {
    expect(() => toActivityRecord({ name: 'task.created', payload: base } as unknown as DomainEvent)).toThrow('neither entityId nor userId');
  });
});
