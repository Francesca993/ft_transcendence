type Entity = 'organization' | 'project' | 'task' | 'comment';
type Change = 'created' | 'updated' | 'deleted';

interface EventBase {
  actorId: string;
  orgId: string;
}

interface EntityEvent extends EventBase {
  entityId: string;
}

// The catalog: event name -> payload. Notifications, realtime and analytics subscribe to these.
export type DomainEvents = Record<`${Entity}.${Change}`, EntityEvent> & {
  'task.assigned': EntityEvent & { assigneeId: string };
  'member.added': EventBase & { userId: string };
  'member.removed': EventBase & { userId: string };
};

export type EventName = keyof DomainEvents;
