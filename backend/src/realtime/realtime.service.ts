import { Inject, Injectable, Logger, type OnModuleDestroy } from '@nestjs/common';
import type { Server } from 'socket.io';
import { orgRoom, userRoom } from './rooms.js';

export type PresenceListener = (userId: string, online: boolean) => void | Promise<void>;

export const OFFLINE_DELAY_MS = Symbol('OFFLINE_DELAY_MS');
export const MAX_CONNECTIONS_PER_USER = 10;

// What the rest of the backend uses to know who is connected and to reach them. A user is online while at least
// one of their tabs is connected, and stays online for a short while after the last one closes so that a page
// reload does not announce them offline and online again.
@Injectable()
export class RealtimeService implements OnModuleDestroy {
  private readonly logger = new Logger(RealtimeService.name);
  private readonly sockets = new Map<string, Set<string>>();
  private readonly goingOffline = new Map<string, NodeJS.Timeout>();
  private readonly listeners: PresenceListener[] = [];
  private server?: Server;

  constructor(@Inject(OFFLINE_DELAY_MS) private readonly offlineDelayMs: number) {}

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

  emitToOrg(orgId: string, event: string, data: unknown) {
    this.server?.to(orgRoom(orgId)).emit(event, data);
  }

  // For when the account goes away, since its open sockets would otherwise live until the token expires.
  disconnectUser(userId: string) {
    this.server?.in(userRoom(userId)).disconnectSockets(true);
  }

  onPresenceChange(listener: PresenceListener) {
    this.listeners.push(listener);
  }

  admit(userId: string, socketId: string): boolean {
    const sockets = this.sockets.get(userId) ?? new Set<string>();
    if (sockets.size >= MAX_CONNECTIONS_PER_USER) return false;
    const wasOnline = this.sockets.has(userId);
    clearTimeout(this.goingOffline.get(userId));
    this.goingOffline.delete(userId);
    sockets.add(socketId);
    this.sockets.set(userId, sockets);
    if (!wasOnline) this.notify(userId, true);
    return true;
  }

  disconnected(userId: string, socketId: string) {
    const sockets = this.sockets.get(userId);
    if (!sockets?.delete(socketId) || sockets.size > 0) return;
    const timer = setTimeout(() => {
      this.goingOffline.delete(userId);
      this.sockets.delete(userId);
      this.notify(userId, false);
    }, this.offlineDelayMs);
    this.goingOffline.set(userId, timer);
  }

  onModuleDestroy() {
    for (const timer of this.goingOffline.values()) clearTimeout(timer);
    this.goingOffline.clear();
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
