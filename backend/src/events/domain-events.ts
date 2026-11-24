import type { TaskStatus } from '../generated/prisma/enums.js';

type Entity = 'organization' | 'project' | 'task';
type Change = 'created' | 'updated' | 'deleted';

interface EventBase {
  actorId: string;
  orgId: string;
}

interface EntityEvent extends EventBase {
  entityId: string;
}

// Once a comment is deleted nothing else says which task or project room to tell, so its events carry both
interface CommentEvent extends EntityEvent {
  taskId: string;
  projectId: string;
}

// The catalog: event name -> payload. Notifications, realtime and analytics subscribe to these.
export type DomainEvents = Record<`${Entity}.${Change}`, EntityEvent> &
  Record<`comment.${Change}`, CommentEvent> & {
  'task.assigned': EntityEvent & { assigneeId: string };
  // Also sent when only the place in the column changes: `from` then equals `to`.
  'task.moved': EntityEvent & { from: TaskStatus; to: TaskStatus };
  'member.added': EventBase & { userId: string };
  'member.removed': EventBase & { userId: string };
};

export type EventName = keyof DomainEvents;

// Discriminated union: narrowing on `name` gives the matching payload.
export type DomainEvent = { [N in EventName]: { name: N; payload: DomainEvents[N] } }[EventName];
