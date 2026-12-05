import { Module } from '@nestjs/common';
import { JwtSecurityModule } from '../auth/jwt-security.module.js';
import { EventsModule } from '../events/events.module.js';
import { PrismaModule } from '../prisma/prisma.module.js';
import { AttachmentStorage } from './attachment-storage.js';
import { AttachmentsController } from './attachments.controller.js';
import { AttachmentsService } from './attachments.service.js';

@Module({
  imports: [PrismaModule, EventsModule, JwtSecurityModule],
  controllers: [AttachmentsController],
  providers: [AttachmentsService, AttachmentStorage],
  exports: [AttachmentStorage],
})
export class FilesModule {}
