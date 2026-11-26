import { Module } from '@nestjs/common';
import { JwtSecurityModule } from '../auth/jwt-security.module.js';
import { EventsModule } from '../events/events.module.js';
import { PrismaModule } from '../prisma/prisma.module.js';
import { DataToolsController } from './data-tools.controller.js';
import { DataToolsService } from './data-tools.service.js';

@Module({
  imports: [PrismaModule, EventsModule, JwtSecurityModule],
  controllers: [DataToolsController],
  providers: [DataToolsService],
})
export class DataToolsModule {}
