import { Module } from '@nestjs/common';
import { EventsModule } from '../events/events.module.js';
import { PrismaModule } from '../prisma/prisma.module.js';
import { ActivityLogService } from './activity-log.service.js';

@Module({
  imports: [PrismaModule, EventsModule],
  providers: [ActivityLogService],
})
export class AnalyticsModule {}
