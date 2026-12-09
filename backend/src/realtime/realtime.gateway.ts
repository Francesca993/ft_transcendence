import { Logger } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import {
  ConnectedSocket,
  MessageBody,
  type OnGatewayConnection,
  type OnGatewayDisconnect,
  type OnGatewayInit,
  SubscribeMessage,
  WebSocketGateway,
} from '@nestjs/websockets';
import { isUUID } from 'class-validator';
import type { Server, Socket } from 'socket.io';
import {
  isOrganizationDomainEvent,
  type DomainEvents,
  type OrganizationDomainEvent,
} from '../events/domain-events.js';
import { EventBus } from '../events/event-bus.js';
import { canInOrg } from '../permissions/permissions.matrix.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { RealtimeService } from './realtime.service.js';
import { boardRoom, isBoard, isInOrg, orgRoom, parseBoard, userRoom } from './rooms.js';

export const MAX_BOARDS_PER_SOCKET = 5;
export const BOARD_VIEWERS = 'board.viewers';

interface SocketData {
  userId?: string;
  expiry?: NodeJS.Timeout;
}

export type BoardReply = { ok: true } | { ok: false; code: 'NOT_READY' | 'INVALID_PAYLOAD' | 'PROJECT_NOT_FOUND' | 'TOO_MANY_BOARDS' };

const toOrg = ({ orgId }: { orgId: string }) => orgRoom(orgId);
const toBoard = ({ orgId, projectId }: { orgId: string; projectId: string }) => boardRoom(orgId, projectId);

const ROUTES: { [N in OrganizationDomainEvent['name']]: (payload: DomainEvents[N]) => string } = {
  'organization.created': toOrg,
  'organization.updated': toOrg,
  'organization.deleted': toOrg,
  'member.added': toOrg,
  'member.removed': toOrg,
  'project.created': toOrg,
  'project.updated': toOrg,
  'project.deleted': toOrg,
  'task.created': toBoard,
  'task.updated': toBoard,
  'task.deleted': toBoard,
  'task.assigned': toBoard,
  'task.moved': toBoard,
  'comment.created': toBoard,
  'comment.updated': toBoard,
  'comment.deleted': toBoard,
  'attachment.created': toBoard,
  'attachment.deleted': toBoard,
};

const roomOf = <N extends OrganizationDomainEvent['name']>(
  name: N,
  payload: DomainEvents[N],
) => ROUTES[name](payload);

const refuse = (code: Exclude<BoardReply, { ok: true }>['code']): BoardReply => ({ ok: false, code });

const projectIdOf = (body: unknown) => {
  const projectId = typeof body === 'object' && body !== null ? (body as { projectId?: unknown }).projectId : undefined;
  return typeof projectId === 'string' && isUUID(projectId) ? projectId : undefined;
};

// The browser connects with the access token in `auth.token` and waits for `ready` before relying on the socket.
// A socket must not outlive the token that opened it, so it is closed when the token expires.
// Organization rooms follow the memberships on their own, boards are joined by the client.
@WebSocketGateway()
export class RealtimeGateway implements OnGatewayInit, OnGatewayConnection, OnGatewayDisconnect {
  private readonly logger = new Logger(RealtimeGateway.name);
  private readonly viewersVersion = new Map<string, number>();
  private server!: Server;

  constructor(
    private readonly jwt: JwtService,
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeService,
    private readonly events: EventBus,
  ) { }

  afterInit(server: Server) {
    this.server = server;
    this.realtime.attach(server);
    this.events.onAny((event) => {
      if (isOrganizationDomainEvent(event)) {
        this.relay(event);
      } else {
        // Friendship events are private to the two users, including their other tabs.
        this.server.to([userRoom(event.payload.actorId), userRoom(event.payload.recipientId)])
          .emit(event.name, event.payload);
      }
    });
    // `disconnect` runs after the socket has left its rooms, so the boards it was on are read here.
    server.on('connection', (socket) => {
      socket.on('disconnecting', () => {
        for (const room of socket.rooms) {
          if (isBoard(room)) this.publishViewers(room, [socket.id]);
        }
      });
    });
  }

  async handleConnection(client: Socket) {
    const session = await this.authenticate(client.handshake.auth['token']);
    // The client may leave during any of these waits, and a closed socket must not join a room or count as online.
    if (client.disconnected) return;
    if (!session) {
      client.emit('unauthorized');
      client.disconnect(true);
      return;
    }
    const { userId } = session;
    await client.join(userRoom(userId));
    const orgIds = await this.orgIdsOf(userId);
    if (client.disconnected) return;
    await client.join(orgIds.map(orgRoom));
    // A removal that lands between the read and the join finds no socket to evict, so the memberships are read again.
    // Only the rooms joined from the first read are checked, since the relay keeps the others right.
    const current = new Set(await this.orgIdsOf(userId));
    if (client.disconnected) return;
    for (const orgId of orgIds) {
      if (!current.has(orgId)) await client.leave(orgRoom(orgId));
    }
    if (!this.realtime.admit(userId, client.id)) {
      client.emit('too_many_connections');
      client.disconnect(true);
      return;
    }
    const data = client.data as SocketData;
    data.userId = userId;
    data.expiry = setTimeout(() => client.disconnect(true), session.expiresAt - Date.now());
    client.emit('ready');
  }

  handleDisconnect(client: Socket) {
    const { userId, expiry } = client.data as SocketData;
    clearTimeout(expiry);
    if (userId) this.realtime.disconnected(userId, client.id);
  }

  @SubscribeMessage('board:join')
  async joinBoard(@ConnectedSocket() client: Socket, @MessageBody() body: unknown): Promise<BoardReply> {
    const { userId } = client.data as SocketData;
    if (!userId) return refuse('NOT_READY');
    const projectId = projectIdOf(body);
    if (!projectId) return refuse('INVALID_PAYLOAD');
    const orgId = await this.boardOrgOf(userId, projectId);
    if (client.disconnected) return refuse('NOT_READY');
    if (!orgId) return refuse('PROJECT_NOT_FOUND');
    const room = boardRoom(orgId, projectId);
    if (!client.rooms.has(room) && [...client.rooms].filter(isBoard).length >= MAX_BOARDS_PER_SOCKET) {
      return refuse('TOO_MANY_BOARDS');
    }
    await client.join(room);
    // Same race as at connection time, with the removal arriving between the check and the join.
    if ((await this.boardOrgOf(userId, projectId)) !== orgId) {
      await client.leave(room);
      return refuse('PROJECT_NOT_FOUND');
    }
    await this.emitViewers(room);
    return { ok: true };
  }

  @SubscribeMessage('board:leave')
  async leaveBoard(@ConnectedSocket() client: Socket, @MessageBody() body: unknown): Promise<BoardReply> {
    if (!(client.data as SocketData).userId) return refuse('NOT_READY');
    const projectId = projectIdOf(body);
    if (!projectId) return refuse('INVALID_PAYLOAD');
    const rooms = [...client.rooms].filter((room) => room.endsWith(`:project:${projectId}`));
    for (const room of rooms) await client.leave(room);
    for (const room of rooms) await this.emitViewers(room);
    return { ok: true };
  }

  // Runs without awaiting so that rooms change and events go out in the order the services emitted them.
  private relay(event: OrganizationDomainEvent) {
    if (event.name === 'organization.created') this.server.in(userRoom(event.payload.actorId)).socketsJoin(orgRoom(event.payload.orgId));
    if (event.name === 'member.added') this.server.in(userRoom(event.payload.userId)).socketsJoin(orgRoom(event.payload.orgId));

    this.server.to(roomOf(event.name, event.payload)).emit(event.name, event.payload);

    if (event.name === 'member.removed') this.leaveOrg(userRoom(event.payload.userId), event.payload.orgId);
    if (event.name === 'organization.deleted') this.leaveOrg(orgRoom(event.payload.orgId), event.payload.orgId);
    if (event.name === 'project.deleted') this.server.socketsLeave(boardRoom(event.payload.orgId, event.payload.entityId));
  }

  private leaveOrg(room: string, orgId: string) {
    const boards = new Map<string, string[]>();
    for (const socketId of this.server.sockets.adapter.rooms.get(room) ?? []) {
      const socket = this.server.sockets.sockets.get(socketId);
      if (!socket) continue;
      for (const joined of socket.rooms) {
        if (!isInOrg(joined, orgId)) continue;
        if (isBoard(joined)) boards.set(joined, [...(boards.get(joined) ?? []), socket.id]);
        void socket.leave(joined);
      }
    }
    for (const [board, gone] of boards) this.publishViewers(board, gone);
  }

  private publishViewers(room: string, skip: readonly string[] = []) {
    void this.emitViewers(room, skip).catch((error: unknown) => {
      this.logger.error(`Failed to publish viewers of ${room}`, error instanceof Error ? error.stack : undefined);
    });
  }

  private async orgIdsOf(userId: string) {
    const memberships = await this.prisma.membership.findMany({ where: { userId }, select: { orgId: true } });
    return memberships.map(({ orgId }) => orgId);
  }

  private async boardOrgOf(userId: string, projectId: string) {
    const membership = await this.prisma.membership.findFirst({
      where: { userId, org: { projects: { some: { id: projectId } } } },
      select: { orgId: true, role: true },
    });
    return membership && canInOrg(membership.role, 'task:read') ? membership.orgId : undefined;
  }

  // Not a domain event: the activity log records those, and this is only who is looking right now.
  // A slower read must not replace the list a later join or leave already sent.
  private async emitViewers(room: string, skip: readonly string[] = []): Promise<void> {
    const where = parseBoard(room);
    if (!where) return;
    const version = (this.viewersVersion.get(room) ?? 0) + 1;
    this.viewersVersion.set(room, version);
    const skipped = new Set(skip);
    const userIds = new Set<string>();
    for (const socketId of this.server.sockets.adapter.rooms.get(room) ?? []) {
      if (skipped.has(socketId)) continue;
      const userId = (this.server.sockets.sockets.get(socketId)?.data as SocketData | undefined)?.userId;
      if (userId) userIds.add(userId);
    }
    const viewers =
      userIds.size === 0
        ? []
        : await this.prisma.user.findMany({
          where: { id: { in: [...userIds] } },
          select: { id: true, displayName: true },
          orderBy: [{ displayName: 'asc' }, { id: 'asc' }],
        });
    if (this.viewersVersion.get(room) !== version) return;
    if (viewers.length === 0) this.viewersVersion.delete(room);
    const broadcast = skip.length > 0 ? this.server.to(room).except([...skip]) : this.server.to(room);
    broadcast.emit(BOARD_VIEWERS, { ...where, viewers });
  }

  private async authenticate(token: unknown) {
    if (typeof token !== 'string' || !token) return undefined;
    let payload: { sub?: unknown; exp?: unknown };
    try {
      payload = await this.jwt.verifyAsync(token, { algorithms: ['HS256'] });
    } catch {
      return undefined;
    }
    if (typeof payload.sub !== 'string' || typeof payload.exp !== 'number') return undefined;
    const user = await this.prisma.user.findUnique({ where: { id: payload.sub }, select: { id: true } });
    return user ? { userId: user.id, expiresAt: payload.exp * 1000 } : undefined;
  }
}
