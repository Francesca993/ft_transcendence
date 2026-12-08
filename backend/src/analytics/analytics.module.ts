import { Module } from '@nestjs/common';
import { JwtSecurityModule } from '../auth/jwt-security.module.js';
import { EventsModule } from '../events/events.module.js';
import { PrismaModule } from '../prisma/prisma.module.js';
import { RealtimeModule } from '../realtime/realtime.module.js';
import { ActivityLogService } from './activity-log.service.js';
import { AnalyticsController } from './analytics.controller.js';
import { AnalyticsService } from './analytics.service.js';

@Module({
  imports: [PrismaModule, EventsModule, JwtSecurityModule, RealtimeModule],
  controllers: [AnalyticsController],
  providers: [ActivityLogService, AnalyticsService],
})
export class AnalyticsModule {}
