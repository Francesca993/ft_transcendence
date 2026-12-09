import { Injectable, OnModuleInit } from '@nestjs/common';
import { EventBus } from '../events/event-bus.js';
import { isOrganizationDomainEvent, type OrganizationDomainEvent, } from '../events/domain-events.js';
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
    this.events.onAny((event) => {
      if (isOrganizationDomainEvent(event)) {
        return this.record(event);
      }
    });
  }

  async record(event: OrganizationDomainEvent) {
    await this.prisma.activityLog.create({ data: toActivityRecord(event) });
    const { orgId } = event.payload;
    this.realtime.emitToOrg(orgId, 'activity.recorded', { orgId });
  }
}
