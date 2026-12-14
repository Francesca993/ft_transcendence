import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { MatDialog } from '@angular/material/dialog';
import { TranslocoTestingModule } from '@jsverse/transloco';
import { of, Subject } from 'rxjs';
import { Realtime } from '../../core/realtime/realtime';
import { Friend, FriendRequest } from '../../core/api/models';
import { Notifier } from '../../shared/ui/notifier';
import { Friends } from './friends';

const person = { id: 'u2', displayName: 'ciccio pasticcio', avatarUrl: 'default.png' };
const pending = { id: 'r1', createdAt: '2026-12-09', user: person };

describe('Friends', () => {
  let fixture: ComponentFixture<Friends>;
  let http: HttpTestingController;
  let el: HTMLElement;
  let realtime: {
    friendships: Subject<void>;
    connections: Subject<void>;
    friendPresence: Subject<unknown>;
  };
  const notifier = { success: vi.fn(), error: vi.fn() };
  const dialog = { open: vi.fn() };

  function lists(
    friends: Friend[] = [],
    received: FriendRequest[] = [],
    sent: FriendRequest[] = [],
  ) {
    http.expectOne('/api/friends').flush(friends);
    http.expectOne('/api/friends/requests/received').flush(received);
    http.expectOne('/api/friends/requests/sent').flush(sent);
  }

  async function search(status = 'NONE', requestId: string | null = null) {
    const input = el.querySelector('input')!;
    input.value = '  ciccio  ';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    el.querySelector('form')!.dispatchEvent(
      new Event('submit', { bubbles: true, cancelable: true }),
    );
    const request = http.expectOne('/api/users/search?q=ciccio');
    expect(request.request.method).toBe('GET');
    request.flush([{ ...person, relationshipStatus: status, friendRequestId: requestId }]);
    await fixture.whenStable();
  }

  function click(text: string, root: ParentNode = el) {
    const button = Array.from(root.querySelectorAll('button')).find((b) =>
      b.textContent?.includes(text),
    );
    expect(button).toBeDefined();
    button!.click();
  }

  beforeEach(async () => {
    realtime = {
      friendships: new Subject(),
      connections: new Subject(),
      friendPresence: new Subject(),
    };
    vi.clearAllMocks();
    dialog.open.mockReturnValue({ afterClosed: () => of(true) });
    await TestBed.configureTestingModule({
      imports: [
        Friends,
        TranslocoTestingModule.forRoot({
          langs: { it: {} },
          translocoConfig: { availableLangs: ['it'], defaultLang: 'it' },
        }),
      ],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: Realtime, useValue: realtime },
        { provide: Notifier, useValue: notifier },
        { provide: MatDialog, useValue: dialog },
      ],
    }).compileComponents();
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(Friends);
    el = fixture.nativeElement;
    lists();
    await fixture.whenStable();
  });

  afterEach(() => http.verify());

  it('submits the form and shows people with an add action', async () => {
    await search();
    expect(el.querySelector('.results')?.textContent).toContain(person.displayName);
    click('friends.actions.add');
    const request = http.expectOne('/api/friends/requests');
    expect(request.request.method).toBe('POST');
    expect(request.request.body).toEqual({ recipientId: person.id });
    request.flush({ id: 'r1', status: 'PENDING' });
    lists([], [], [pending]);
    http
      .expectOne('/api/users/search?q=ciccio')
      .flush([{ ...person, relationshipStatus: 'REQUEST_SENT', friendRequestId: 'r1' }]);
    await fixture.whenStable();
    expect(el.textContent).toContain('friends.status.sent');
    expect(el.querySelectorAll('.friend-section')[1].textContent).toContain(person.displayName);
    expect(el.textContent).not.toContain('friends.actions.add');
  });

  it('accepts a request and refreshes the friend list', async () => {
    await search('REQUEST_RECEIVED', 'r1');
    click('friends.actions.accept');
    const request = http.expectOne('/api/friends/requests/r1/accept');
    expect(request.request.method).toBe('PATCH');
    request.flush({ id: 'r1', status: 'ACCEPTED' });
    lists([{ ...person, online: true }]);
    http
      .expectOne('/api/users/search?q=ciccio')
      .flush([{ ...person, relationshipStatus: 'FRIENDS', friendRequestId: null }]);
    await fixture.whenStable();
    expect(el.textContent).toContain('friends.status.friends');
    expect(el.querySelector('.online')?.textContent).toContain('friends.status.online');
    expect(el.querySelector('a.name')?.getAttribute('href')).toBe('/friends/u2');
  });

  it.each(['REQUEST_SENT', 'REQUEST_RECEIVED'])('deletes a pending %s request', async (status) => {
    await search(status, 'r1');
    click(status === 'REQUEST_SENT' ? 'friends.actions.cancel' : 'friends.actions.reject');
    const request = http.expectOne('/api/friends/requests/r1');
    expect(request.request.method).toBe('DELETE');
    request.flush(null);
    lists();
    http
      .expectOne('/api/users/search?q=ciccio')
      .flush([{ ...person, relationshipStatus: 'NONE', friendRequestId: null }]);
    await fixture.whenStable();
    expect(el.textContent).toContain('friends.actions.add');
  });

  it('refreshes for remote changes, presence and reconnect, and confirms removal', async () => {
    realtime.friendships.next();
    lists([], [pending]);
    await fixture.whenStable();
    expect(el.querySelector('.friend-section')?.textContent).toContain(person.displayName);
    realtime.friendPresence.next({ userId: 'u2', online: true });
    lists([{ ...person, online: true }]);
    await fixture.whenStable();
    expect(el.querySelector('.online')).not.toBeNull();
    realtime.connections.next();
    lists([{ ...person, online: false }]);
    await fixture.whenStable();
    expect(el.querySelector('.online')).toBeNull();
    click('friends.actions.remove');
    expect(dialog.open).toHaveBeenCalled();
    const request = http.expectOne('/api/friends/u2');
    expect(request.request.method).toBe('DELETE');
    request.flush(null);
    lists();
    await fixture.whenStable();
    expect(el.textContent).toContain('friends.list.empty');
  });

  it('reports an action conflict and reloads the relationship', async () => {
    await search();
    click('friends.actions.add');
    http
      .expectOne('/api/friends/requests')
      .flush({ code: 'FRIEND_REQUEST_RECEIVED' }, { status: 409, statusText: 'Conflict' });
    expect(notifier.error).toHaveBeenCalledWith('errors.FRIEND_REQUEST_RECEIVED');
    lists([], [pending]);
    http
      .expectOne('/api/users/search?q=ciccio')
      .flush([{ ...person, relationshipStatus: 'REQUEST_RECEIVED', friendRequestId: 'r1' }]);
    await fixture.whenStable();
    expect(el.textContent).toContain('friends.actions.accept');
  });
});
