import type { TaskStatus } from '../generated/prisma/enums.js';

type Entity = 'organization' | 'project';
type Change = 'created' | 'updated' | 'deleted';

interface EventBase {
  actorId: string;
  orgId: string;
  // People to tell when their row is already gone by the time the event is handled.
  notifyUserIds?: string[];
}

interface EntityEvent extends EventBase {
  entityId: string;
}

// Once a task or a comment is deleted nothing else says which board to tell, so their events carry it.
interface TaskEvent extends EntityEvent {
  projectId: string;
}

// What another open board needs to show the card without reading it again
export interface TaskSnapshot {
  id: string;
  projectId: string;
  title: string;
  description: string | null;
  status: TaskStatus;
  dueDate: string | null;
  assigneeId: string | null;
  position: number;
  version: number;
  createdAt: string;
}

interface CommentEvent extends TaskEvent {
  taskId: string;
}

interface AttachmentEvent extends TaskEvent {
  taskId: string;
}

interface FriendRequestEvent {
  actorId: string;
  recipientId: string;
  entityId: string;
}

// The catalog: event name -> payload. Notifications, realtime and analytics subscribe to these.
export type DomainEvents = Record<`${Entity}.${Change}`, EntityEvent> &
  Record<`task.${Change}`, TaskEvent> &
  Record<`comment.${Change}`, CommentEvent> &
  Record<'attachment.created' | 'attachment.deleted', AttachmentEvent> & {
    'task.created': TaskEvent & { task?: TaskSnapshot };
    'task.updated': TaskEvent & { task?: TaskSnapshot };
    'task.assigned': TaskEvent & { assigneeId: string };
    // Also sent when only the place in the column changes: `from` then equals `to`.
    'task.moved': TaskEvent & { from: TaskStatus; to: TaskStatus; position: number; version: number };
    'member.added': EventBase & { userId: string };
    'member.removed': EventBase & { userId: string };
    'friend.requested': FriendRequestEvent;
    'friend.accepted': FriendRequestEvent;
    'friend.cancelled': FriendRequestEvent;
    'friend.rejected': FriendRequestEvent;
    'friend.removed': FriendRequestEvent;
  };

export type EventName = keyof DomainEvents;

// Discriminated union: narrowing on `name` gives the matching payload.
export type DomainEvent = { [N in EventName]: { name: N; payload: DomainEvents[N] } }[EventName];

export type OrganizationDomainEvent = Extract<DomainEvent, { payload: { orgId: string } }>;

export function isOrganizationDomainEvent(
  event: DomainEvent,
): event is OrganizationDomainEvent {
  return 'orgId' in event.payload;
}