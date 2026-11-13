import { Injectable, Logger } from '@nestjs/common';
import type { DomainEvent, DomainEvents, EventName } from './domain-events.js';

type Handler<N extends EventName> = (payload: DomainEvents[N]) => void | Promise<void>;
type AnyHandler = (event: DomainEvent) => void | Promise<void>;

// Fire and forget: a failing handler is logged and never reaches the code that emitted.
// Services emit after the commit, never inside the transaction.
@Injectable()
export class EventBus {
  private readonly logger = new Logger(EventBus.name);
  private readonly handlers = new Map<EventName, Handler<EventName>[]>();
  private readonly anyHandlers: AnyHandler[] = [];

  on<N extends EventName>(name: N, handler: Handler<N>): void {
    this.handlers.set(name, [...(this.handlers.get(name) ?? []), handler as Handler<EventName>]);
  }

  onAny(handler: AnyHandler): void {
    this.anyHandlers.push(handler);
  }

  emit<N extends EventName>(name: N, payload: DomainEvents[N]): void {
    for (const handler of this.handlers.get(name) ?? []) {
      void this.run(name, () => handler(payload));
    }
    const event = { name, payload } as DomainEvent;
    for (const handler of this.anyHandlers) {
      void this.run(name, () => handler(event));
    }
  }

  private async run(name: EventName, call: () => void | Promise<void>): Promise<void> {
    try {
      await call();
    } catch (error) {
      this.logger.error(`Handler of "${name}" failed`, error instanceof Error ? error.stack : String(error));
    }
  }
}
