import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { Socket } from 'socket.io-client';
import { Session } from '../auth/session';
import { Realtime, SOCKET_FACTORY } from './realtime';

describe('Realtime', () => {
  const handlers = new Map<string, ((...args: unknown[]) => void)[]>();
  let auth: ((done: (data: { token: string | null }) => void) => void) | undefined;
  let boardJoinAck: ((reply: unknown) => void) | undefined;
  const socket = {
    on(event: string, handler: (...args: unknown[]) => void) {
      handlers.set(event, [...(handlers.get(event) ?? []), handler]);
      return socket;
    },
    emit: vi.fn(),
    disconnect: vi.fn(),
  };

  function trigger(event: string, payload?: unknown): void {
    for (const handler of handlers.get(event) ?? []) handler(payload);
  }

  beforeEach(() => {
    handlers.clear();
    auth = undefined;
    boardJoinAck = undefined;
    socket.disconnect.mockClear();
    socket.emit.mockClear();
    socket.emit.mockImplementation((event: string, _payload: unknown, ack?: (reply: unknown) => void) => {
      if (event === 'board:join') boardJoinAck = ack;
      return socket;
    });
    sessionStorage.setItem('accessToken', 'abc');
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        {
          provide: SOCKET_FACTORY,
          useValue: (options: { auth: (done: (data: { token: string | null }) => void) => void }) => {
            auth = options.auth;
            return socket as unknown as Socket;
          },
        },
      ],
    });
  });

  afterEach(() => {
    sessionStorage.clear();
    TestBed.resetTestingModule();
  });

  function start(): Realtime {
    const realtime = TestBed.inject(Realtime);
    TestBed.tick();
    return realtime;
  }

  it('connects with the access token and reopens a board after ready', () => {
    const realtime = start();
    const received: { token: string | null }[] = [];
    auth?.((data) => received.push(data));
    expect(received).toEqual([{ token: 'abc' }]);

    realtime.watchBoard('p1');
    expect(socket.emit).not.toHaveBeenCalled();

    trigger('ready');
    expect(socket.emit).toHaveBeenCalledWith('board:join', { projectId: 'p1' }, expect.any(Function));

    const joined: string[] = [];
    realtime.boardReady.subscribe((projectId) => joined.push(projectId));
    expect(joined).toEqual([]);
    boardJoinAck?.({ ok: true });
    expect(joined).toEqual(['p1']);
  });

  it('leaves a board without waiting for a reply', () => {
    const realtime = start();
    realtime.watchBoard('p1');
    trigger('ready');
    realtime.leaveBoard('p1');
    expect(socket.emit).toHaveBeenCalledWith('board:leave', { projectId: 'p1' });
  });

  it('passes on the comment events of the open boards', () => {
    const realtime = start();
    const received: string[] = [];
    realtime.comments.subscribe((event) => received.push(event.entityId));
    for (const name of ['comment.created', 'comment.updated', 'comment.deleted']) {
      trigger(name, { projectId: 'p1', taskId: 't1', entityId: name });
    }
    expect(received).toEqual(['comment.created', 'comment.updated', 'comment.deleted']);
  });

  it('passes on the growth of the activity log, and every ready as a connection', () => {
    const realtime = start();
    const orgs: string[] = [];
    let connections = 0;
    realtime.activity.subscribe((event) => orgs.push(event.orgId));
    realtime.connections.subscribe(() => connections++);

    trigger('ready');
    trigger('activity.recorded', { orgId: 'o1' });
    trigger('ready');

    expect(orgs).toEqual(['o1']);
    expect(connections).toBe(2);
  });

  it('passes on the attachment events of the open boards', () => {
    const realtime = start();
    const received: string[] = [];
    realtime.attachments.subscribe((event) => received.push(event.entityId));
    for (const name of ['attachment.created', 'attachment.deleted']) {
      trigger(name, { projectId: 'p1', taskId: 't1', entityId: name });
    }
    expect(received).toEqual(['attachment.created', 'attachment.deleted']);
  });

  it('closes the socket when the session ends', () => {
    start();
    TestBed.inject(Session).logout();
    TestBed.tick();
    expect(socket.disconnect).toHaveBeenCalled();
  });

  it('passes friendship changes and private presence updates to subscribers', () => {
    const realtime = start();
    let changes = 0;
    const presence: unknown[] = [];
    realtime.friendships.subscribe(() => changes++);
    realtime.friendPresence.subscribe((event) => presence.push(event));
    for (const name of ['friend.requested', 'friend.accepted', 'friend.cancelled', 'friend.rejected', 'friend.removed']) {
      trigger(name, { actorId: 'u1', recipientId: 'u2', entityId: 'r1' });
    }
    trigger('friend.presence', { userId: 'u2', online: true });
    expect(changes).toBe(5);
    expect(presence).toEqual([{ userId: 'u2', online: true }]);
  });

  it('does not keep retrying after the server refuses the token', () => {
    start();
    trigger('unauthorized');
    expect(socket.disconnect).toHaveBeenCalled();
  });

  it('passes created and updated notifications to subscribers', () => {
    const realtime = start();
    const received: unknown[] = [];
    realtime.notifications.subscribe((notification) => received.push(notification));
    trigger('notification.created', { id: 'n1', readAt: null });
    trigger('notification.updated', { id: 'n1', readAt: '2026-12-09T10:00:00.000Z' });
    expect(received).toEqual([
      { id: 'n1', readAt: null },
      { id: 'n1', readAt: '2026-12-09T10:00:00.000Z' },
    ]);
  });
});
