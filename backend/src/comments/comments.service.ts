import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { taskNotFound } from '../common/domain-errors.js';
import { hasPrismaCode } from '../common/prisma-errors.js';
import { EventBus } from '../events/event-bus.js';
import type { Prisma } from '../generated/prisma/client.js';
import { canInOrg } from '../permissions/permissions.matrix.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { TasksService } from '../tasks/tasks.service.js';

const commentNotFound = () => new NotFoundException({ code: 'COMMENT_NOT_FOUND', message: 'Comment not found' });

// The author is exposed by id and name only.
const publicComment = {
  id: true,
  taskId: true,
  text: true,
  createdAt: true,
  author: { select: { id: true, displayName: true } },
} satisfies Prisma.CommentSelect;

// A comment is reached only through its task, found with its project and organization, so a comment of another
// task or organization is "not found". The route guard decides who may call these methods; the one rule that
// depends on the comment itself, who may delete it, is checked here. Every event is emitted after the write.
@Injectable()
export class CommentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly events: EventBus,
    private readonly tasks: TasksService,
  ) {}

  // Oldest first.
  async listForTask(orgId: string, projectId: string, taskId: string) {
    await this.tasks.get(orgId, projectId, taskId);
    return this.prisma.comment.findMany({
      where: { taskId },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: publicComment,
    });
  }

  async create(actorId: string, orgId: string, projectId: string, taskId: string, text: string) {
    await this.tasks.get(orgId, projectId, taskId);
    const comment = await this.prisma.comment
      .create({ data: { taskId, authorId: actorId, text }, select: publicComment })
      .catch((error: unknown) => {
        // The task was deleted after the check above.
        if (hasPrismaCode(error, 'P2003')) throw taskNotFound();
        throw error;
      });
    this.events.emit('comment.created', { actorId, orgId, projectId, taskId, entityId: comment.id });
    return comment;
  }

  // The author deletes their own comment; anyone else needs a role that the matrix allows to delete comments.
  async remove(actorId: string, orgId: string, projectId: string, taskId: string, commentId: string) {
    await this.tasks.get(orgId, projectId, taskId);
    const comment = await this.prisma.comment.findFirst({ where: { id: commentId, taskId }, select: { authorId: true } });
    if (!comment) throw commentNotFound();
    if (comment.authorId !== actorId) await this.assertCanDeleteOthers(actorId, orgId);
    await this.prisma.comment.delete({ where: { id: commentId } }).catch((error: unknown) => {
      if (hasPrismaCode(error, 'P2025')) throw commentNotFound();
      throw error;
    });
    this.events.emit('comment.deleted', {
      actorId,
      orgId,
      projectId,
      taskId,
      entityId: commentId,
      ...(comment.authorId ? { notifyUserIds: [comment.authorId] } : {}),
    });
  }

  private async assertCanDeleteOthers(actorId: string, orgId: string) {
    const membership = await this.prisma.membership.findUnique({
      where: { userId_orgId: { userId: actorId, orgId } },
      select: { role: true },
    });
    if (!membership || !canInOrg(membership.role, 'comment:delete')) {
      throw new ForbiddenException({ code: 'INSUFFICIENT_ROLE', message: 'Only the author or a moderator can delete this comment' });
    }
  }
}
