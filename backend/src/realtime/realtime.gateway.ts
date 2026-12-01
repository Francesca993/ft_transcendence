import { JwtService } from '@nestjs/jwt';
import {
  type OnGatewayConnection,
  type OnGatewayDisconnect,
  type OnGatewayInit,
  WebSocketGateway,
} from '@nestjs/websockets';
import type { Server, Socket } from 'socket.io';
import { PrismaService } from '../prisma/prisma.service.js';
import { RealtimeService, userRoom } from './realtime.service.js';

interface SocketData {
  userId?: string;
  expiry?: NodeJS.Timeout;
}

// The browser connects with the access token in `auth.token` and waits for `ready` before relying on the socket.
// A socket must not outlive the token that opened it, so it is closed when the token expires.
@WebSocketGateway()
export class RealtimeGateway implements OnGatewayInit, OnGatewayConnection, OnGatewayDisconnect {
  constructor(
    private readonly jwt: JwtService,
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeService,
  ) {}

  afterInit(server: Server) {
    this.realtime.attach(server);
  }

  async handleConnection(client: Socket) {
    const session = await this.authenticate(client.handshake.auth['token']);
    if (!session) {
      client.emit('unauthorized');
      client.disconnect(true);
      return;
    }
    await client.join(userRoom(session.userId));
    // The client may have left while the token was being checked, and then nothing would mark it offline.
    if (client.disconnected) return;
    const data = client.data as SocketData;
    data.userId = session.userId;
    data.expiry = setTimeout(() => client.disconnect(true), session.expiresAt - Date.now());
    this.realtime.connected(session.userId, client.id);
    client.emit('ready');
  }

  handleDisconnect(client: Socket) {
    const { userId, expiry } = client.data as SocketData;
    clearTimeout(expiry);
    if (userId) this.realtime.disconnected(userId, client.id);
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
