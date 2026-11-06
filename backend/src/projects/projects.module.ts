import { Module } from '@nestjs/common';
import { EventsModule } from '../events/events.module.js';
import { PrismaModule } from '../prisma/prisma.module.js';
import { ProjectsService } from './projects.service.js';

@Module({
  imports: [PrismaModule, EventsModule],
  providers: [ProjectsService],
  exports: [ProjectsService],
})
export class ProjectsModule {}
