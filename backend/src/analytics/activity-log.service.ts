import { Injectable, OnModuleInit } from '@nestjs/common';
import { EventBus } from '../events/event-bus.js';
import type { DomainEvent } from '../events/domain-events.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { RealtimeService } from '../realtime/realtime.service.js';
import { toActivityRecord } from './activity-record.js';

// Runs after the action committed, so a failure is logged by the bus and does not fail the request.
@Injectable()
export class ActivityLogService implements OnModuleInit {
  constructor(
    private readonly prisma: PrismaService,
    private readonly events: EventBus,
    private readonly realtime: RealtimeService,
  ) {}

  onModuleInit() {
    this.events.onAny((event) => this.record(event));
  }

  async record(event: DomainEvent) {
    await this.prisma.activityLog.create({ data: toActivityRecord(event) });
    const { orgId } = event.payload;
    this.realtime.emitToOrg(orgId, 'activity.recorded', { orgId });
  }
}
