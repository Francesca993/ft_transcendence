import { Component, computed, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { RouterLink } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import { catchError, defer, EMPTY, finalize, merge, startWith, Subject, switchMap } from 'rxjs';
import { apiErrorKey } from '../../core/api/api-error';
import { AppNotification, NotificationPage } from '../../core/api/models';
import { NotificationsApi } from '../../core/api/notifications-api';
import { activeLang } from '../../core/i18n/language';
import { Realtime } from '../../core/realtime/realtime';
import { LocalDatePipe } from '../../shared/pipes/local-date-pipe';
import { Notifier } from '../../shared/ui/notifier';
import { UnreadNotifications } from './unread-notifications';

export const NOTIFICATIONS_PAGE_SIZE = 20;

const KNOWN_EVENTS = new Set([
  'organization.updated',
  'organization.deleted',
  'project.created',
  'project.updated',
  'project.deleted',
  'member.added',
  'member.removed',
  'task.assigned',
  'task.updated',
  'task.moved',
  'task.deleted',
  'comment.created',
  'comment.updated',
  'comment.deleted',
  'attachment.created',
  'attachment.deleted',
  'friend.requested',
  'friend.accepted',
  'friend.cancelled',
  'friend.rejected',
  'friend.removed',
]);

export function notificationMessageKey(notification: AppNotification): string {
  return KNOWN_EVENTS.has(notification.event)
    ? `notifications.events.${notification.event}`
    : 'notifications.events.other';
}

export function notificationLink(notification: AppNotification): string | null {
  const [entity, change] = notification.event.split('.');
  if (entity === 'friend') {
    return '/friends';
  }
  if (!notification.orgId) {
    return null;
  }
  const org = `/organizations/${notification.orgId}`;
  if (entity === 'organization') {
    return change === 'deleted' ? null : org;
  }
  if (entity === 'member') {
    return change === 'removed' ? null : org;
  }
  if (entity === 'project') {
    return change === 'deleted' || !notification.entityId
      ? null
      : `${org}/projects/${notification.entityId}`;
  }
  if (!notification.projectId) {
    return org;
  }
  const project = `${org}/projects/${notification.projectId}`;
  if (entity === 'task') {
    return change === 'deleted' || !notification.entityId
      ? project
      : `${project}/tasks/${notification.entityId}`;
  }
  return notification.taskId ? `${project}/tasks/${notification.taskId}` : project;
}

@Component({
  imports: [
    TranslocoPipe,
    RouterLink,
    MatButtonModule,
    MatButtonToggleModule,
    MatProgressBarModule,
    LocalDatePipe,
  ],
  selector: 'app-notifications',
  styleUrl: './notifications.scss',
  templateUrl: './notifications.html',
})
export class Notifications {
  private readonly api = inject(NotificationsApi);
  private readonly realtime = inject(Realtime);
  private readonly unread = inject(UnreadNotifications);
  private readonly notifier = inject(Notifier);
  private readonly destroyRef = inject(DestroyRef);
  private readonly refresh = new Subject<void>();

  protected readonly lang = activeLang();
  protected readonly page = signal(1);
  protected readonly unreadOnly = signal(false);
  protected readonly result = signal<NotificationPage | null>(null);
  protected readonly loading = signal(false);
  protected readonly errorKey = signal<string | null>(null);
  protected readonly busy = signal<string | null>(null);
  protected readonly pages = computed(() => {
    const result = this.result();
    return result ? Math.max(1, Math.ceil(result.total / result.pageSize)) : 1;
  });

  protected readonly messageKey = notificationMessageKey;
  protected readonly linkOf = notificationLink;

  constructor() {
    merge(this.refresh, this.realtime.notifications, this.realtime.connections)
      .pipe(
        startWith(null),
        switchMap(() =>
          defer(() => {
            this.loading.set(true);
            this.errorKey.set(null);
            return this.api.list(this.page(), NOTIFICATIONS_PAGE_SIZE, this.unreadOnly()).pipe(
              catchError((error: unknown) => {
                this.errorKey.set(apiErrorKey(error));
                return EMPTY;
              }),
              finalize(() => this.loading.set(false)),
            );
          }),
        ),
        takeUntilDestroyed(),
      )
      .subscribe((result) => {
        if (result.items.length === 0 && result.page > 1) {
          this.page.set(result.page - 1);
          this.reload();
          return;
        }
        this.result.set(result);
      });
  }

  protected reload(): void {
    this.refresh.next();
  }

  protected showUnreadOnly(unreadOnly: boolean): void {
    this.unreadOnly.set(unreadOnly);
    this.page.set(1);
    this.reload();
  }

  protected goTo(page: number): void {
    this.page.set(page);
    this.reload();
  }

  protected toggleRead(notification: AppNotification): void {
    if (this.busy()) {
      return;
    }
    this.busy.set(notification.id);
    this.api
      .setRead(notification.id, notification.readAt === null)
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        finalize(() => this.busy.set(null)),
      )
      .subscribe({
        next: () => {
          this.unread.reload();
          this.reload();
        },
        error: (error: unknown) => this.notifier.error(apiErrorKey(error)),
      });
  }

  protected opened(notification: AppNotification): void {
    if (notification.readAt !== null) {
      return;
    }
    this.api.setRead(notification.id, true).subscribe({
      next: () => this.unread.reload(),
      error: () => undefined,
    });
  }
}
