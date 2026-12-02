import type { DomainEvent, DomainEvents, EventName } from '../events/domain-events.js';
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
      subjectId: null,
      details: undefined,
    });
  });

  it('keeps what an event carries beyond the common data in details', () => {
    const assigned: DomainEvent = { name: 'task.assigned', payload: { ...base, entityId: 't1', assigneeId: 'u2' } };
    const moved: DomainEvent = { name: 'task.moved', payload: { ...base, entityId: 't1', from: 'TODO', to: 'DONE' } };

    expect(toActivityRecord(assigned)).toMatchObject({ entityType: 'task', action: 'assigned', entityId: 't1', subjectId: 'u2' });
    expect(toActivityRecord(assigned).details).toBeUndefined();
    expect(toActivityRecord(moved)).toMatchObject({ entityType: 'task', action: 'moved', entityId: 't1', details: { from: 'TODO', to: 'DONE' } });
  });

  it('logs a member event on the user it is about, who is not the actor', () => {
    const record = toActivityRecord({ name: 'member.removed', payload: { ...base, userId: 'u9' } });

    expect(record).toEqual({
      userId: 'u1',
      orgId: 'o1',
      entityType: 'member',
      action: 'removed',
      entityId: null,
      subjectId: 'u9',
      details: undefined,
    });
  });

  it('refuses an event that says nothing about what it is about', () => {
    expect(() => toActivityRecord({ name: 'task.created', payload: base } as unknown as DomainEvent)).toThrow('neither entityId nor userId');
  });

  it('keeps the ids of people only in the two columns tied to an account', () => {
    const common = { actorId: 'person-actor', orgId: 'o1' };
    const entity = { ...common, entityId: 'e1' };
    const comment = { ...entity, taskId: 't1', projectId: 'p1' };
    const member = { ...common, userId: 'person-member' };
    const samples: { [N in EventName]: DomainEvents[N] } = {
      'organization.created': entity,
      'organization.updated': entity,
      'organization.deleted': entity,
      'project.created': entity,
      'project.updated': entity,
      'project.deleted': entity,
      'task.created': entity,
      'task.updated': entity,
      'task.deleted': entity,
      'task.assigned': { ...entity, assigneeId: 'person-assignee' },
      'task.moved': { ...entity, from: 'TODO', to: 'DONE' },
      'comment.created': comment,
      'comment.updated': comment,
      'comment.deleted': comment,
      'member.added': member,
      'member.removed': member,
    };

    for (const [name, payload] of Object.entries(samples)) {
      const record = toActivityRecord({ name, payload } as DomainEvent);
      expect(JSON.stringify({ ...record, userId: undefined, subjectId: undefined }), name).not.toContain('person-');
    }
  });
});
