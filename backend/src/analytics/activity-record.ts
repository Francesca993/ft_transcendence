import type { DomainEvent } from '../events/domain-events.js';
import type { Prisma } from '../generated/prisma/client.js';

export function toActivityRecord({ name, payload }: DomainEvent): Prisma.ActivityLogUncheckedCreateInput {
  const [entityType, action] = name.split('.') as [string, string];
  const { actorId, orgId, ...rest } = payload;
  // Entity events carry `entityId`, member events the `userId` they are about. The ids of people go to columns that
  // a deleted account empties, never to `details`, which takes everything else so new fields are logged as they are.
  const { entityId, userId, assigneeId, ...details } = rest as {
    entityId?: string;
    userId?: string;
    assigneeId?: string;
  } & Record<string, unknown>;
  if (!entityId && !userId) throw new Error(`The event "${name}" carries neither entityId nor userId`);
  return {
    userId: actorId,
    orgId,
    entityType,
    action,
    entityId: entityId ?? null,
    subjectId: userId ?? assigneeId ?? null,
    details: Object.keys(details).length > 0 ? (details as Prisma.InputJsonObject) : undefined,
  };
}
