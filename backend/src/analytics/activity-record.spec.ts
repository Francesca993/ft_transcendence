import type { DomainEvents, OrganizationDomainEvent } from '../events/domain-events.js';
import { toActivityRecord } from './activity-record.js';

const base = { actorId: 'u1', orgId: 'o1' };

describe('toActivityRecord', () => {
  it('turns an entity event into who, where, what and which one, without details', () => {
    expect(
      toActivityRecord({ name: 'project.created', payload: { ...base, entityId: 'p1' } }),
    ).toEqual({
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
    const assigned: OrganizationDomainEvent = {
      name: 'task.assigned',
      payload: { ...base, projectId: 'p1', entityId: 't1', assigneeId: 'u2' },
    };
    const moved: OrganizationDomainEvent = {
      name: 'task.moved',
      payload: {
        ...base,
        projectId: 'p1',
        entityId: 't1',
        from: 'TODO',
        to: 'DONE',
        position: 1,
        version: 2,
      },
    };

    expect(toActivityRecord(assigned)).toMatchObject({
      entityType: 'task',
      action: 'assigned',
      entityId: 't1',
      subjectId: 'u2',
    });
    expect(toActivityRecord(assigned).details).toEqual({ projectId: 'p1' });
    expect(toActivityRecord(moved)).toMatchObject({
      entityType: 'task',
      action: 'moved',
      entityId: 't1',
      details: { projectId: 'p1', from: 'TODO', to: 'DONE' },
    });
  });

  it('does not duplicate a task snapshot in the activity details', () => {
    const task = {
      id: 't1',
      projectId: 'p1',
      title: 'Task',
      description: 'Long description',
      status: 'TODO' as const,
      dueDate: null,
      assigneeId: null,
      position: 0,
      version: 1,
      createdAt: '2026-01-01T00:00:00.000Z',
    };

    const record = toActivityRecord({
      name: 'task.created',
      payload: { ...base, projectId: 'p1', entityId: 't1', task },
    });

    expect(record.details).toEqual({ projectId: 'p1' });
  });

  it('logs a member event on the user it is about, who is not the actor', () => {
    const record = toActivityRecord({
      name: 'member.removed',
      payload: { ...base, userId: 'u9' },
    });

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

  it('does not log the accounts a notification has to reach', () => {
    const record = toActivityRecord({
      name: 'organization.deleted',
      payload: { ...base, entityId: 'o1', notifyUserIds: ['person-a', 'person-b'] },
    });

    expect(record.details).toBeUndefined();
    expect(JSON.stringify(record)).not.toContain('person-');
  });

  it('refuses an event that says nothing about what it is about', () => {
    expect(() =>
      toActivityRecord(
        { name: 'task.created', payload: base } as unknown as OrganizationDomainEvent,
      ),
    ).toThrow('neither entityId nor userId');
  });

  it('keeps the ids of people only in the two columns tied to an account', () => {
    const common = { actorId: 'person-actor', orgId: 'o1' };
    const entity = { ...common, entityId: 'e1' };
    const task = { ...entity, projectId: 'p1' };
    const comment = { ...task, taskId: 't1' };
    const member = { ...common, userId: 'person-member' };

    const samples: { [N in OrganizationDomainEvent['name']]: DomainEvents[N] } = {
      'organization.created': entity,
      'organization.updated': entity,
      'organization.deleted': entity,
      'project.created': entity,
      'project.updated': entity,
      'project.deleted': entity,
      'task.created': task,
      'task.updated': task,
      'task.deleted': task,
      'task.assigned': { ...task, assigneeId: 'person-assignee' },
      'task.moved': { ...task, from: 'TODO', to: 'DONE', position: 0, version: 2 },
      'comment.created': comment,
      'comment.updated': comment,
      'comment.deleted': comment,
      'attachment.created': comment,
      'attachment.deleted': comment,
      'member.added': member,
      'member.removed': member,
    };

    for (const [name, payload] of Object.entries(samples)) {
      const record = toActivityRecord({ name, payload } as OrganizationDomainEvent);
      expect(
        JSON.stringify({ ...record, userId: undefined, subjectId: undefined }),
        name,
      ).not.toContain('person-');
    }
  });
});