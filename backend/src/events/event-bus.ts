import { Injectable, Logger } from '@nestjs/common';
import type { DomainEvents, EventName } from './domain-events.js';

type Handler<N extends EventName> = (payload: DomainEvents[N]) => void | Promise<void>;

// Fire and forget: a failing handler is logged and never reaches the code that emitted.
// Services emit after the commit, never inside the transaction.
@Injectable()
export class EventBus {
  private readonly logger = new Logger(EventBus.name);
  private readonly handlers = new Map<EventName, Handler<EventName>[]>();

  on<N extends EventName>(name: N, handler: Handler<N>): void {
    this.handlers.set(name, [...(this.handlers.get(name) ?? []), handler as Handler<EventName>]);
  }

  emit<N extends EventName>(name: N, payload: DomainEvents[N]): void {
    for (const handler of this.handlers.get(name) ?? []) {
      void this.run(name, handler, payload);
    }
  }

  private async run(name: EventName, handler: Handler<EventName>, payload: DomainEvents[EventName]): Promise<void> {
    try {
      await handler(payload);
    } catch (error) {
      this.logger.error(`Handler of "${name}" failed`, error instanceof Error ? error.stack : String(error));
    }
  }
}
