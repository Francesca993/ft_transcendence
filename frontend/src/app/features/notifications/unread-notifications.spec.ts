import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Subject } from 'rxjs';
import { Session } from '../../core/auth/session';
import { Realtime } from '../../core/realtime/realtime';
import { UnreadNotifications } from './unread-notifications';

const COUNT_URL = '/api/notifications?page=1&pageSize=1&unread=true';

describe('UnreadNotifications', () => {
  let http: HttpTestingController;
  let realtime: { notifications: Subject<unknown>; connections: Subject<void> };

  function setup(): UnreadNotifications {
    realtime = { notifications: new Subject(), connections: new Subject() };
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: Realtime, useValue: realtime },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    const unread = TestBed.inject(UnreadNotifications);
    TestBed.tick();
    return unread;
  }

  function flushCount(total: number): void {
    http.expectOne(COUNT_URL).flush({ items: [], page: 1, pageSize: 1, total });
  }

  afterEach(() => {
    http.verify();
    sessionStorage.clear();
  });

  it('reads the count when logged in and again on every notification event', () => {
    sessionStorage.setItem('accessToken', 'abc');
    const unread = setup();
    flushCount(3);
    expect(unread.count()).toBe(3);

    realtime.notifications.next({ id: 'n1' });
    flushCount(4);
    expect(unread.count()).toBe(4);

    realtime.connections.next();
    flushCount(2);
    unread.reload();
    flushCount(1);
    expect(unread.count()).toBe(1);
  });

  it('shows zero without asking the server when logged out', () => {
    sessionStorage.setItem('accessToken', 'abc');
    const unread = setup();
    flushCount(5);

    TestBed.inject(Session).logout();
    TestBed.tick();
    expect(unread.count()).toBe(0);
  });

  it('keeps the last count when the request fails', () => {
    sessionStorage.setItem('accessToken', 'abc');
    const unread = setup();
    flushCount(2);
    unread.reload();
    http.expectOne(COUNT_URL).flush(null, { status: 500, statusText: 'Server Error' });
    expect(unread.count()).toBe(2);
  });
});
