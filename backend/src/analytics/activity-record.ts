import type { OrganizationDomainEvent } from '../events/domain-events.js';
import type { Prisma } from '../generated/prisma/client.js';

export function toActivityRecord(
  { name, payload }: OrganizationDomainEvent,
): Prisma.ActivityLogUncheckedCreateInput {
  const [entityType, action] = name.split('.') as [string, string];
  const { actorId, orgId, ...rest } = payload;
  // Entity events carry `entityId`, member events the `userId` they are about. People ids go to columns that
  // a deleted account empties, never to `details`. Snapshots and move versions are transport data, not activity details.
  const { entityId, userId, assigneeId, notifyUserIds, task, position, version, ...details } = rest as {
    entityId?: string;
    userId?: string;
    assigneeId?: string;
    notifyUserIds?: string[];
    task?: unknown;
    position?: number;
    version?: number;
  } & Record<string, unknown>;
  void notifyUserIds;
  void task;
  void position;
  void version;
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
