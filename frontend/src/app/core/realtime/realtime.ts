import { effect, inject, Injectable, InjectionToken, untracked } from '@angular/core';
import { Observable, Subject } from 'rxjs';
import { io, Socket } from 'socket.io-client';
import { Task, TaskStatus, AppNotification } from '../api/models';
import { Session } from '../auth/session';

type SocketFactory = typeof io;

export const SOCKET_FACTORY = new InjectionToken<SocketFactory>('SOCKET_FACTORY', {
  factory: () => io,
});

const TASK_EVENTS = ['task.created', 'task.updated', 'task.deleted', 'task.assigned', 'task.moved'] as const;
const COMMENT_EVENTS = ['comment.created', 'comment.updated', 'comment.deleted'] as const;
const ATTACHMENT_EVENTS = ['attachment.created', 'attachment.deleted'] as const;
const FRIEND_EVENTS = ['friend.requested', 'friend.accepted', 'friend.cancelled', 'friend.rejected', 'friend.removed'] as const;
const NOTIFICATION_EVENTS = ['notification.created', 'notification.updated'] as const;


export interface FriendPresence {
  userId: string;
  online: boolean;
}

export interface BoardTaskEvent {
  name: (typeof TASK_EVENTS)[number] | 'project.deleted';
  actorId: string;
  orgId: string;
  projectId: string;
  entityId: string;
  from?: TaskStatus;
  to?: TaskStatus;
  position?: number;
  version?: number;
  task?: Task;
}

export interface BoardCommentEvent {
  projectId: string;
  taskId: string;
  entityId: string;
}

export type BoardAttachmentEvent = BoardCommentEvent;

export interface ActivityRecorded {
  orgId: string;
}

export interface MembershipRemoved {
  orgId: string;
  userId: string;
}

export interface BoardViewers {
  orgId: string;
  projectId: string;
  viewers: { id: string; displayName: string }[];
}

// One socket for the whole app. Organization rooms are joined by the server.
// Board rooms are opened here and opened again after every `ready`, including a reconnect.
@Injectable({ providedIn: 'root' })
export class Realtime {
  private readonly session = inject(Session);
  private readonly openSocket = inject(SOCKET_FACTORY);
  private socket: Socket | null = null;
  private ready = false;
  private readonly boards = new Set<string>();

  private readonly taskSubject = new Subject<BoardTaskEvent>();
  private readonly commentSubject = new Subject<BoardCommentEvent>();
  private readonly attachmentSubject = new Subject<BoardAttachmentEvent>();
  private readonly removedSubject = new Subject<MembershipRemoved>();
  private readonly viewerSubject = new Subject<BoardViewers>();
  private readonly boardReadySubject = new Subject<string>();
  private readonly activitySubject = new Subject<ActivityRecorded>();
  private readonly connectionSubject = new Subject<void>();
  private readonly friendSubject = new Subject<void>();
  private readonly presenceSubject = new Subject<FriendPresence>();
  private readonly notificationSubject = new Subject<AppNotification>();

  readonly friendships = this.friendSubject.asObservable();
  readonly friendPresence = this.presenceSubject.asObservable();
  readonly notifications: Observable<AppNotification> = this.notificationSubject.asObservable();

  readonly tasks: Observable<BoardTaskEvent> = this.taskSubject.asObservable();
  readonly comments: Observable<BoardCommentEvent> = this.commentSubject.asObservable();
  readonly attachments: Observable<BoardAttachmentEvent> = this.attachmentSubject.asObservable();
  readonly removals: Observable<MembershipRemoved> = this.removedSubject.asObservable();
  readonly viewers: Observable<BoardViewers> = this.viewerSubject.asObservable();
  readonly boardReady: Observable<string> = this.boardReadySubject.asObservable();
  readonly activity: Observable<ActivityRecorded> = this.activitySubject.asObservable();
  // Every `ready`, so that what changed while the socket was away can be read again.
  readonly connections: Observable<void> = this.connectionSubject.asObservable();

  constructor() {
    effect(() => {
      const token = this.session.token();
      untracked(() => this.connect(token));
    });
  }

  watchBoard(projectId: string): void {
    if (!projectId) return;
    this.boards.add(projectId);
    if (this.ready && this.socket) this.joinBoard(this.socket, projectId);
  }

  leaveBoard(projectId: string): void {
    this.boards.delete(projectId);
    // No reply is awaited: if the socket closed before the server answered (logout, expired
    // session), a pending reply would fail with "socket has been disconnected".
    if (this.ready) this.socket?.emit('board:leave', { projectId });
  }

  private connect(token: string | null): void {
    this.ready = false;
    this.socket?.disconnect();
    this.socket = null;
    if (!token) return;

    const socket = this.openSocket({
      auth: (done) => done({ token: this.session.token() }),
      transports: ['websocket'],
    });
    this.socket = socket;

    for (const name of FRIEND_EVENTS) {
      socket.on(name, () => this.friendSubject.next());
    }
    socket.on('friend.presence', (payload: FriendPresence) => this.presenceSubject.next(payload));
    
    for (const name of NOTIFICATION_EVENTS) {
      socket.on(name, (payload: AppNotification) => this.notificationSubject.next(payload));
    }

    socket.on('ready', () => {
      this.ready = true;
      for (const projectId of this.boards) this.joinBoard(socket, projectId);
      this.connectionSubject.next();
    });
    socket.on('unauthorized', () => socket.disconnect());
    socket.on('too_many_connections', () => socket.disconnect());

    for (const name of TASK_EVENTS) {
      socket.on(name, (payload: Omit<BoardTaskEvent, 'name'>) => {
        this.taskSubject.next({ ...payload, name });
      });
    }
    for (const name of COMMENT_EVENTS) {
      socket.on(name, (payload: BoardCommentEvent) => this.commentSubject.next(payload));
    }
    for (const name of ATTACHMENT_EVENTS) {
      socket.on(name, (payload: BoardAttachmentEvent) => this.attachmentSubject.next(payload));
    }
    socket.on('project.deleted', (payload: { actorId: string; orgId: string; entityId: string }) => {
      this.taskSubject.next({
        name: 'project.deleted',
        actorId: payload.actorId,
        orgId: payload.orgId,
        projectId: payload.entityId,
        entityId: payload.entityId,
      });
    });
    socket.on('activity.recorded', (payload: ActivityRecorded) =>
      this.activitySubject.next(payload),
    );
    socket.on('member.removed', (payload: MembershipRemoved) => this.removedSubject.next(payload));
    socket.on('board.viewers', (payload: BoardViewers) => this.viewerSubject.next(payload));
  }

  private joinBoard(socket: Socket, projectId: string): void {
    socket.emit('board:join', { projectId }, (reply: unknown) => {
      if (
        typeof reply === 'object' &&
        reply !== null &&
        'ok' in reply &&
        reply.ok === true &&
        this.socket === socket &&
        this.ready &&
        this.boards.has(projectId)
      ) {
        this.boardReadySubject.next(projectId);
      }
    });
  }
}
