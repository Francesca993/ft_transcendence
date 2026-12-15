import { Module } from '@nestjs/common';
import { APP_FILTER, APP_PIPE } from '@nestjs/core';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter.js';
import { createValidationPipe } from './common/pipes/validation.pipe.js';
import { HealthModule } from './health/health.module.js';
import { PrismaModule } from './prisma/prisma.module.js';
import { AuthModule } from './auth/auth.module.js';
import { AnalyticsModule } from './analytics/analytics.module.js';
import { ProjectsModule } from './projects/projects.module.js';
import { TasksModule } from './tasks/tasks.module.js';
import { CommentsModule } from './comments/comments.module.js';
import { FilesModule } from './files/files.module.js';
import { SearchModule } from './search/search.module.js';
import { DataToolsModule } from './data-tools/data-tools.module.js';
import { NotificationsModule } from './notifications/notifications.module.js';
import { RealtimeModule } from './realtime/realtime.module.js';
import { AdminModule } from './admin/admin.module.js';


@Module({
  imports: [HealthModule, PrismaModule, AuthModule, ProjectsModule, TasksModule, CommentsModule, FilesModule, SearchModule, AnalyticsModule, DataToolsModule, RealtimeModule, NotificationsModule, AdminModule],
  providers: [
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
    { provide: APP_PIPE, useFactory: createValidationPipe },
  ],
})
export class AppModule {}
