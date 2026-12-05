import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  Injectable,
  Logger,
  NotFoundException,
  PayloadTooLargeException,
  StreamableFile,
} from '@nestjs/common';
import { taskNotFound } from '../common/domain-errors.js';
import { hasPrismaCode } from '../common/prisma-errors.js';
import { EventBus } from '../events/event-bus.js';
import type { Prisma } from '../generated/prisma/client.js';
import { canInOrg } from '../permissions/permissions.matrix.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { AttachmentStorage, type PlacedAttachment } from './attachment-storage.js';
import { MAX_ATTACHMENT_BYTES, MAX_ATTACHMENTS_PER_TASK, attachmentFileName, contentDisposition, loadableAttachment } from './attachment-types.js';

const attachmentNotFound = () => new NotFoundException({ code: 'ATTACHMENT_NOT_FOUND', message: 'Attachment not found' });

const publicAttachment = {
  id: true,
  taskId: true,
  fileName: true,
  mimeType: true,
  size: true,
  createdAt: true,
  uploader: { select: { id: true, displayName: true } },
} satisfies Prisma.AttachmentSelect;

// An attachment is reached only through its task, and the task only through the project and organization of the
// route, so one that belongs elsewhere is "not found". The route guard decides who may call these methods.
// Who may delete a particular attachment is checked here. Events are emitted after the write.
@Injectable()
export class AttachmentsService {
  private readonly logger = new Logger(AttachmentsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly events: EventBus,
    private readonly storage: AttachmentStorage,
  ) {}

  // Called from main, before listen. Not OnModuleInit: generating the OpenAPI document also builds the app.
  async recover(): Promise<void> {
    const rows = await this.prisma.attachment.findMany({
      select: { id: true, task: { select: { id: true, project: { select: { id: true, orgId: true } } } } },
    });
    const placed: PlacedAttachment[] = rows.map((row) => ({
      id: row.id,
      taskId: row.task.id,
      projectId: row.task.project.id,
      orgId: row.task.project.orgId,
    }));
    await this.storage.reconcile(placed);
  }

  async list(orgId: string, projectId: string, taskId: string) {
    await this.assertTask(orgId, projectId, taskId);
    return this.prisma.attachment.findMany({
      where: { taskId },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: publicAttachment,
    });
  }

  async create(actorId: string, orgId: string, projectId: string, taskId: string, file: Express.Multer.File | undefined) {
    if (!file?.buffer) {
      throw new BadRequestException({ code: 'ATTACHMENT_REQUIRED', message: 'Attachment file is required' });
    }
    if (file.buffer.length > MAX_ATTACHMENT_BYTES) {
      throw new PayloadTooLargeException({ code: 'ATTACHMENT_TOO_LARGE', message: 'Attachment is larger than 10 MiB' });
    }
    const mimeType = await loadableAttachment(file.buffer);
    if (!mimeType) {
      throw new BadRequestException({
        code: 'ATTACHMENT_TYPE_NOT_ALLOWED',
        message: 'Only PNG, JPEG, GIF, WebP and PDF files are allowed',
      });
    }
    await this.assertTask(orgId, projectId, taskId);
    const id = this.storage.newId();
    const fileName = attachmentFileName(file.originalname ?? '', mimeType);
    await this.storage.writeIncoming(id, file.buffer);
    let inserted = false;
    let placed = false;
    try {
      const attachment = await this.insert(actorId, orgId, projectId, taskId, id, fileName, mimeType, file.buffer.length);
      inserted = true;
      await this.storage.place(orgId, projectId, taskId, id);
      placed = true;
      // The task may have been deleted and its directory removed between the insert and the rename.
      const still = await this.prisma.attachment.findUnique({ where: { id }, select: { id: true } });
      if (!still) {
        await this.storage.removeFile(orgId, projectId, taskId, id);
        throw taskNotFound();
      }
      this.events.emit('attachment.created', { actorId, orgId, projectId, taskId, entityId: id });
      return attachment;
    } catch (error) {
      if (inserted && !placed) {
        await this.prisma.attachment.delete({ where: { id } }).catch((deleteError: unknown) => {
          if (!hasPrismaCode(deleteError, 'P2025')) throw deleteError;
        });
      }
      if (!placed) await this.storage.removeIncoming(id);
      if (error instanceof HttpException) throw error;
      if (hasPrismaCode(error, 'P2003')) throw taskNotFound();
      throw error;
    }
  }

  async content(orgId: string, projectId: string, taskId: string, attachmentId: string, download: boolean) {
    await this.assertTask(orgId, projectId, taskId);
    const attachment = await this.prisma.attachment.findFirst({
      where: { id: attachmentId, taskId },
      select: { id: true, taskId: true, fileName: true, mimeType: true, size: true },
    });
    if (!attachment) throw attachmentNotFound();
    let handle;
    try {
      handle = await this.storage.open(orgId, projectId, attachment.taskId, attachment.id);
    } catch (error) {
      if (!(error instanceof Error) || !('code' in error) || error.code !== 'ENOENT') throw error;
      this.logger.error(`Attachment ${attachment.id} has no file`, error.stack);
      throw attachmentNotFound();
    }
    return new StreamableFile(handle.createReadStream(), {
      type: attachment.mimeType,
      length: attachment.size,
      disposition: contentDisposition(download ? 'attachment' : 'inline', attachment.fileName),
    });
  }

  async remove(actorId: string, orgId: string, projectId: string, taskId: string, attachmentId: string) {
    await this.assertTask(orgId, projectId, taskId);
    const attachment = await this.prisma.attachment.findFirst({
      where: { id: attachmentId, taskId },
      select: { uploaderId: true },
    });
    if (!attachment) throw attachmentNotFound();
    if (attachment.uploaderId !== actorId) await this.assertCanDeleteOthers(actorId, orgId);
    try {
      await this.prisma.attachment.delete({ where: { id: attachmentId } });
    } catch (error) {
      if (hasPrismaCode(error, 'P2025')) throw attachmentNotFound();
      throw error;
    }
    this.events.emit('attachment.deleted', {
      actorId,
      orgId,
      projectId,
      taskId,
      entityId: attachmentId,
      ...(attachment.uploaderId ? { notifyUserIds: [attachment.uploaderId] } : {}),
    });
    await this.storage.removeFile(orgId, projectId, taskId, attachmentId);
  }

  // Holds the task row so two uploads cannot both pass the count, and a delete cannot pass between the count and the insert.
  private async insert(
    actorId: string,
    orgId: string,
    projectId: string,
    taskId: string,
    id: string,
    fileName: string,
    mimeType: string,
    size: number,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<{ id: string }[]>`
        SELECT t.id FROM "Task" t
        INNER JOIN "Project" p ON p.id = t."projectId"
        WHERE t.id = ${taskId} AND t."projectId" = ${projectId} AND p."orgId" = ${orgId}
        FOR UPDATE OF t`;
      if (rows.length === 0) throw taskNotFound();
      const count = await tx.attachment.count({ where: { taskId } });
      if (count >= MAX_ATTACHMENTS_PER_TASK) {
        throw new ConflictException({
          code: 'ATTACHMENT_LIMIT',
          message: `A task can have at most ${MAX_ATTACHMENTS_PER_TASK} attachments`,
        });
      }
      return tx.attachment.create({
        data: { id, taskId, uploaderId: actorId, fileName, mimeType, size },
        select: publicAttachment,
      });
    });
  }

  private async assertTask(orgId: string, projectId: string, taskId: string) {
    const task = await this.prisma.task.findFirst({
      where: { id: taskId, projectId, project: { orgId } },
      select: { id: true },
    });
    if (!task) throw taskNotFound();
  }

  private async assertCanDeleteOthers(actorId: string, orgId: string) {
    const membership = await this.prisma.membership.findUnique({
      where: { userId_orgId: { userId: actorId, orgId } },
      select: { role: true },
    });
    if (!membership || !canInOrg(membership.role, 'attachment:delete')) {
      throw new ForbiddenException({
        code: 'INSUFFICIENT_ROLE',
        message: 'Only the uploader or a moderator can delete this attachment',
      });
    }
  }
}
