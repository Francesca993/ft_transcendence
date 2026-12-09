import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { TranslocoTestingModule } from '@jsverse/transloco';
import { Subject } from 'rxjs';
import { AppNotification } from '../../core/api/models';
import { Realtime } from '../../core/realtime/realtime';
import { Notifier } from '../../shared/ui/notifier';
import {
  notificationLink,
  notificationMessageKey,
  Notifications,
  NOTIFICATIONS_PAGE_SIZE,
} from './notifications';
import { UnreadNotifications } from './unread-notifications';

function notification(changes: Partial<AppNotification> = {}): AppNotification {
  return {
    id: 'n1',
    event: 'task.assigned',
    orgId: 'o1',
    entityId: 't1',
    projectId: 'p1',
    taskId: null,
    readAt: null,
    createdAt: '2026-12-09T10:00:00.000Z',
    actor: { id: 'u2', displayName: 'Ada' },
    ...changes,
  };
}

describe('notificationLink', () => {
  it('opens the task, the project, the organization or the friends page', () => {
    expect(notificationLink(notification())).toBe('/organizations/o1/projects/p1/tasks/t1');
    expect(
      notificationLink(notification({ event: 'comment.created', entityId: 'c1', taskId: 't9' })),
    ).toBe('/organizations/o1/projects/p1/tasks/t9');
    expect(
      notificationLink(notification({ event: 'project.updated', entityId: 'p2', projectId: null })),
    ).toBe('/organizations/o1/projects/p2');
    expect(notificationLink(notification({ event: 'member.added', projectId: null }))).toBe(
      '/organizations/o1',
    );
    expect(notificationLink(notification({ event: 'friend.requested', orgId: null }))).toBe(
      '/friends',
    );
  });

  it('has no link when the target is gone', () => {
    expect(notificationLink(notification({ event: 'organization.deleted' }))).toBeNull();
    expect(notificationLink(notification({ event: 'project.deleted' }))).toBeNull();
    expect(notificationLink(notification({ event: 'member.removed' }))).toBeNull();
    expect(notificationLink(notification({ event: 'task.deleted' }))).toBe(
      '/organizations/o1/projects/p1',
    );
  });
});

describe('notificationMessageKey', () => {
  it('uses the event name, or a generic text for unknown events', () => {
    expect(notificationMessageKey(notification())).toBe('notifications.events.task.assigned');
    expect(notificationMessageKey(notification({ event: 'something.new' }))).toBe(
      'notifications.events.other',
    );
  });
});

describe('Notifications', () => {
  let fixture: ComponentFixture<Notifications>;
  let http: HttpTestingController;
  let el: HTMLElement;
  let realtime: { notifications: Subject<unknown>; connections: Subject<void> };
  const unread = { reload: vi.fn() };
  const notifier = { error: vi.fn() };

  function url(page = 1, unreadOnly = false): string {
    const filter = unreadOnly ? '&unread=true' : '';
    return `/api/notifications?page=${page}&pageSize=${NOTIFICATIONS_PAGE_SIZE}${filter}`;
  }

  async function flushList(
    items: AppNotification[],
    total = items.length,
    page = 1,
    unreadOnly = false,
  ) {
    http
      .expectOne(url(page, unreadOnly))
      .flush({ items, page, pageSize: NOTIFICATIONS_PAGE_SIZE, total });
    await fixture.whenStable();
  }

  function button(text: string): HTMLButtonElement {
    const found = Array.from(el.querySelectorAll('button')).find((b) =>
      b.textContent?.includes(text),
    );
    expect(found).toBeDefined();
    return found!;
  }

  beforeEach(async () => {
    vi.clearAllMocks();
    realtime = { notifications: new Subject(), connections: new Subject() };
    await TestBed.configureTestingModule({
      imports: [
        Notifications,
        TranslocoTestingModule.forRoot({
          langs: { it: {} },
          translocoConfig: { availableLangs: ['it'], defaultLang: 'it' },
        }),
      ],
      providers: [
        provideRouter([{ path: '**', children: [] }]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: Realtime, useValue: realtime },
        { provide: UnreadNotifications, useValue: unread },
        { provide: Notifier, useValue: notifier },
      ],
    }).compileComponents();
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(Notifications);
    el = fixture.nativeElement;
    await fixture.whenStable();
  });

  afterEach(() => http.verify());

  it('lists the notifications with a link and marks unread ones', async () => {
    await flushList([notification(), notification({ id: 'n2', readAt: '2026-12-09T11:00:00Z' })]);
    const items = el.querySelectorAll('li');
    expect(items.length).toBe(2);
    expect(items[0].classList).toContain('unread');
    expect(items[1].classList).not.toContain('unread');
    expect(items[0].querySelector('a')?.getAttribute('href')).toBe(
      '/organizations/o1/projects/p1/tasks/t1',
    );
    expect(items[0].textContent).toContain('notifications.events.task.assigned');
  });

  it('shows an empty message', async () => {
    await flushList([]);
    expect(el.querySelector('li.empty')?.textContent).toContain('notifications.empty');
  });

  it('marks a notification read and refreshes the list and the badge', async () => {
    await flushList([notification()]);
    button('notifications.markRead').click();
    const patch = http.expectOne('/api/notifications/n1');
    expect(patch.request.method).toBe('PATCH');
    expect(patch.request.body).toEqual({ read: true });
    patch.flush(notification({ readAt: '2026-12-09T12:00:00Z' }));
    await flushList([notification({ readAt: '2026-12-09T12:00:00Z' })]);
    expect(unread.reload).toHaveBeenCalled();
    expect(button('notifications.markUnread')).toBeDefined();
  });

  it('marks an unread notification read when its link is opened', async () => {
    await flushList([notification()]);
    el.querySelector('a')!.click();
    http.expectOne('/api/notifications/n1').flush(notification({ readAt: 'x' }));
    expect(unread.reload).toHaveBeenCalled();
  });

  it('shows only unread notifications when the filter is on', async () => {
    await flushList([notification()]);
    button('notifications.filter.unread').click();
    await flushList([notification()], 1, 1, true);
    expect(el.querySelectorAll('li').length).toBe(1);
  });

  it('reloads when a notification arrives and pages through the results', async () => {
    await flushList([notification()], 45);
    realtime.notifications.next(notification({ id: 'n9' }));
    await flushList([notification()], 45);

    button('search.next').click();
    await flushList([notification({ id: 'n21' })], 45, 2);
    expect(el.textContent).toContain('search.pageOf');
  });

  it('shows the error and retries', async () => {
    http.expectOne(url()).flush({ code: 'UNAUTHORIZED' }, { status: 401, statusText: 'No' });
    await fixture.whenStable();
    expect(el.querySelector('[role="alert"]')?.textContent).toContain('errors.UNAUTHORIZED');
    button('common.retry').click();
    await flushList([]);
    expect(el.querySelector('[role="alert"]')).toBeNull();
  });
});
