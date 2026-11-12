import type { DomainEvent } from '../events/domain-events.js';
import type { Prisma } from '../generated/prisma/client.js';

export function toActivityRecord({ name, payload }: DomainEvent): Prisma.ActivityLogUncheckedCreateInput {
  const [entityType, action] = name.split('.') as [string, string];
  const { actorId, orgId, ...rest } = payload;
  // Entity events carry `entityId`; member events carry the `userId` the change is about.
  // Everything else in the payload goes to `details`, so new event fields are logged without touching this.
  const { entityId, userId, ...details } = rest as { entityId?: string; userId?: string } & Record<string, unknown>;
  const target = entityId ?? userId;
  if (!target) throw new Error(`The event "${name}" carries neither entityId nor userId`);
  return {
    userId: actorId,
    orgId,
    entityType,
    action,
    entityId: target,
    details: Object.keys(details).length > 0 ? (details as Prisma.InputJsonObject) : undefined,
  };
}
