import { Injectable, NotFoundException, type OnModuleInit } from '@nestjs/common';
import type { DomainEvent, OrganizationDomainEvent } from '../events/domain-events.js';
import { EventBus } from '../events/event-bus.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { RealtimeService } from '../realtime/realtime.service.js';
import type { ListNotificationsQueryDto } from './dto/list-notifications-query.dto.js';

export const NOTIFICATION_CREATED = 'notification.created';
export const NOTIFICATION_UPDATED = 'notification.updated';

const notificationNotFound = () => new NotFoundException({ code: 'NOTIFICATION_NOT_FOUND', message: 'Notification not found' });

const publicNotification = {
  id: true,
  event: true,
  orgId: true,
  entityId: true,
  projectId: true,
  taskId: true,
  readAt: true,
  createdAt: true,
  actor: { select: { id: true, displayName: true } },
} satisfies Prisma.NotificationSelect;

// Saved from domain events after the commit. The actor is not told about their own action.
// A row stays until the account is deleted, including after its organization is gone.
@Injectable()
export class NotificationsService implements OnModuleInit {
  constructor(
    private readonly prisma: PrismaService,
    private readonly events: EventBus,
    private readonly realtime: RealtimeService,
  ) { }

  onModuleInit() {
    this.events.onAny((event) => this.record(event));
  }

  async list(userId: string, query: ListNotificationsQueryDto) {
    const where = { userId, ...(query.unread ? { readAt: null } : {}) };
    const [items, total] = await Promise.all([
      this.prisma.notification.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: query.skip(),
        take: query.pageSize,
        select: publicNotification,
      }),
      this.prisma.notification.count({ where }),
    ]);
    return { items, page: query.page, pageSize: query.pageSize, total };
  }

  async setRead(userId: string, notificationId: string, read: boolean) {
    const current = await this.prisma.notification.findFirst({
      where: { id: notificationId, userId },
      select: publicNotification,
    });
    if (!current) throw notificationNotFound();
    if (read === (current.readAt !== null)) return current;
    const notification = await this.prisma.notification.update({
      where: { id: notificationId },
      data: { readAt: read ? new Date() : null },
      select: publicNotification,
    });
    this.realtime.emitToUser(userId, NOTIFICATION_UPDATED, notification);
    return notification;
  }

  async record(event: DomainEvent) {
    const userIds = await this.concerned(event);
    if (userIds.length === 0) return;
    const created = await this.prisma.notification.createManyAndReturn({ data: userIds.map((userId) => this.row(event, userId)) });
    const actor = await this.prisma.user.findUnique({
      where: { id: event.payload.actorId },
      select: { id: true, displayName: true },
    });
    for (const notification of created) {
      this.realtime.emitToUser(notification.userId, NOTIFICATION_CREATED, {
        id: notification.id,
        event: notification.event,
        orgId: notification.orgId,
        entityId: notification.entityId,
        projectId: notification.projectId,
        taskId: notification.taskId,
        readAt: notification.readAt,
        createdAt: notification.createdAt,
        actor,
      });
    }
  }

  private async concerned(event: DomainEvent): Promise<string[]> {
    const { payload } = event;
    const explicitRecipients =
      'notifyUserIds' in payload ? (payload.notifyUserIds ?? []) : [];
    const named = [...explicitRecipients, ...(await this.lookedUp(event))];
    const userIds = new Set<string>();
    for (const userId of named) if (userId !== event.payload.actorId) userIds.add(userId);
    return [...userIds];
  }

  // The assignee of a task that still exists, or the other members when the organization or a project changes.
  // Creating a task says nothing by itself: assigning it is the event that concerns someone.
  private async lookedUp(event: DomainEvent): Promise<string[]> {
    switch (event.name) {
      case 'organization.created':
      case 'organization.deleted':
      case 'task.created':
      case 'task.deleted':
        return [];

      case 'friend.requested':
      case 'friend.accepted':
      case 'friend.cancelled':
      case 'friend.rejected':
      case 'friend.removed':
        return [event.payload.recipientId];

      case 'member.added':
      case 'member.removed':
        return [event.payload.userId];

      case 'task.assigned':
        return [event.payload.assigneeId];

      case 'organization.updated':
      case 'project.created':
      case 'project.updated':
      case 'project.deleted':
        return this.memberIds(event.payload.orgId);

      case 'task.updated':
        return event.payload.notifyUserIds?.length ? [] : this.assigneeOf(event.payload);

      case 'task.moved':
      case 'comment.created':
      case 'comment.updated':
      case 'comment.deleted':
      case 'attachment.created':
      case 'attachment.deleted':
        return this.assigneeOf(event.payload);

      default: {
        const unexpected: never = event;
        throw new Error(`Unexpected event ${(unexpected as DomainEvent).name}`);
      }
    }
  }

  private async memberIds(orgId: string) {
    const members = await this.prisma.membership.findMany({ where: { orgId }, select: { userId: true } });
    return members.map((member) => member.userId);
  }

  private async assigneeOf(payload: OrganizationDomainEvent['payload']) {
    const taskId = 'taskId' in payload ? payload.taskId : 'projectId' in payload ? payload.entityId : undefined;
    if (!taskId) return [];
    const task = await this.prisma.task.findFirst({
      where: { id: taskId, project: { orgId: payload.orgId } },
      select: { assigneeId: true },
    });
    return task?.assigneeId ? [task.assigneeId] : [];
  }

  private row(event: DomainEvent, userId: string): Prisma.NotificationCreateManyInput {
    const { payload } = event;
    return {
      userId,
      actorId: payload.actorId,
      orgId: 'orgId' in payload ? payload.orgId : null,
      event: event.name,
      entityId: 'entityId' in payload ? payload.entityId : null,
      projectId: 'projectId' in payload ? payload.projectId : null,
      taskId: 'taskId' in payload ? payload.taskId : null,
    };
  }
}
