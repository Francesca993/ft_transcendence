import { Module } from '@nestjs/common';
import { JwtSecurityModule } from '../auth/jwt-security.module.js';
import { EventsModule } from '../events/events.module.js';
import { PrismaModule } from '../prisma/prisma.module.js';
import { RealtimeGateway } from './realtime.gateway.js';
import { OFFLINE_DELAY_MS, RealtimeService } from './realtime.service.js';

@Module({
  imports: [PrismaModule, JwtSecurityModule, EventsModule],
  providers: [RealtimeGateway, RealtimeService, { provide: OFFLINE_DELAY_MS, useValue: 5_000 }],
  exports: [RealtimeService],
})
export class RealtimeModule {}
