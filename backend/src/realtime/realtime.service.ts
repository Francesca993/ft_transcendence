import { Injectable, Logger } from '@nestjs/common';
import type { Server } from 'socket.io';

export type PresenceListener = (userId: string, online: boolean) => void | Promise<void>;

export const userRoom = (userId: string) => `user:${userId}`;

// What the rest of the backend uses to know who is connected and to reach them. A user is online while at least
// one of their tabs is connected.
@Injectable()
export class RealtimeService {
  private readonly logger = new Logger(RealtimeService.name);
  private readonly sockets = new Map<string, Set<string>>();
  private readonly listeners: PresenceListener[] = [];
  private server?: Server;

  attach(server: Server) {
    this.server = server;
  }

  isOnline(userId: string): boolean {
    return this.sockets.has(userId);
  }

  onlineAmong(userIds: string[]): string[] {
    return userIds.filter((userId) => this.sockets.has(userId));
  }

  emitToUser(userId: string, event: string, data: unknown) {
    this.server?.to(userRoom(userId)).emit(event, data);
  }

  onPresenceChange(listener: PresenceListener) {
    this.listeners.push(listener);
  }

  connected(userId: string, socketId: string) {
    const sockets = this.sockets.get(userId) ?? new Set<string>();
    sockets.add(socketId);
    this.sockets.set(userId, sockets);
    if (sockets.size === 1) this.notify(userId, true);
  }

  disconnected(userId: string, socketId: string) {
    const sockets = this.sockets.get(userId);
    if (!sockets?.delete(socketId) || sockets.size > 0) return;
    this.sockets.delete(userId);
    this.notify(userId, false);
  }

  // A failing listener is logged and never stops the others or the connection.
  private notify(userId: string, online: boolean) {
    for (const listener of this.listeners) {
      Promise.resolve()
        .then(() => listener(userId, online))
        .catch((error: unknown) => {
          this.logger.error('A presence listener failed', error instanceof Error ? error.stack : String(error));
        });
    }
  }
}
