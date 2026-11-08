import { Module } from '@nestjs/common';
import { EventsModule } from '../events/events.module.js';
import { PrismaModule } from '../prisma/prisma.module.js';
import { TasksService } from './tasks.service.js';

@Module({
  imports: [PrismaModule, EventsModule],
  providers: [TasksService],
  exports: [TasksService],
})
export class TasksModule {}
