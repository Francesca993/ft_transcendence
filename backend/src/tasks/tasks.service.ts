import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { projectNotFound, taskNotFound } from '../common/domain-errors.js';
import { hasPrismaCode } from '../common/prisma-errors.js';
import { EventBus } from '../events/event-bus.js';
import type { TaskSnapshot } from '../events/domain-events.js';
import type { Prisma } from '../generated/prisma/client.js';
import type { TaskStatus } from '../generated/prisma/enums.js';
import { AttachmentStorage } from '../files/attachment-storage.js';
import { PrismaService } from '../prisma/prisma.service.js';

export interface TaskInput {
  title: string;
  description?: string | null;
  dueDate?: Date | null;
  assigneeId?: string | null;
}

export interface CreateTaskInput extends TaskInput {
  status?: TaskStatus;
}

const versionConflict = () =>
  new ConflictException({ code: 'TASK_VERSION_CONFLICT', message: 'The task was changed by someone else' });

// A task belongs to a project and, through it, to an organization: it is found only with both.
const inProject = (orgId: string, projectId: string, taskId: string) => ({ id: taskId, projectId, project: { orgId } });

// Every method takes the organization and the project together with the task, so a task of another project or
// organization is "not found". Who may call these methods is decided by the permission guard, not here.
// Changes to a task need the version the caller last saw: if someone else changed it meanwhile, the call fails with
// TASK_VERSION_CONFLICT instead of overwriting. Every event is emitted after the write.
@Injectable()
export class TasksService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly events: EventBus,
    private readonly attachments: AttachmentStorage,
  ) {}

  // The new task goes at the end of its column (status, TODO by default).
  async create(actorId: string, orgId: string, projectId: string, input: CreateTaskInput) {
    if (input.assigneeId) await this.assertCanBeAssigned(orgId, input.assigneeId);
    const task = await this.prisma.$transaction(async (tx) => {
      await this.lockProject(tx, orgId, projectId);
      const status = input.status ?? 'TODO';
      const last = await tx.task.aggregate({ where: { projectId, status }, _max: { position: true } });
      return tx.task.create({ data: { ...input, projectId, status, position: (last._max.position ?? -1) + 1 } });
    });
    this.events.emit('task.created', { actorId, orgId, projectId, entityId: task.id, task: snapshot(task) });
    if (task.assigneeId) this.events.emit('task.assigned', { actorId, orgId, projectId, entityId: task.id, assigneeId: task.assigneeId });
    return task;
  }

  // In board order: by column (TODO, IN_PROGRESS, DONE), then by position.
  async listForProject(orgId: string, projectId: string) {
    const project = await this.prisma.project.findFirst({ where: { id: projectId, orgId }, select: { id: true } });
    if (!project) throw projectNotFound();
    return this.prisma.task.findMany({ where: { projectId }, orderBy: [{ status: 'asc' }, { position: 'asc' }] });
  }

  async get(orgId: string, projectId: string, taskId: string) {
    const task = await this.prisma.task.findFirst({ where: inProject(orgId, projectId, taskId) });
    if (!task) throw taskNotFound();
    return task;
  }

  // Not for moving: status and position change only through move. `null` clears description, due date or assignee.
  async update(
    actorId: string,
    orgId: string,
    projectId: string,
    taskId: string,
    version: number,
    changes: Partial<TaskInput>,
  ) {
    if (changes.assigneeId) await this.assertCanBeAssigned(orgId, changes.assigneeId);
    const previous = await this.get(orgId, projectId, taskId);
    const task = await this.updateIfVersion(this.prisma, orgId, projectId, taskId, version, changes);
    const previousAssigneeId = previous.assigneeId !== task.assigneeId ? previous.assigneeId : null;
    this.events.emit('task.updated', {
      actorId,
      orgId,
      projectId,
      entityId: taskId,
      task: snapshot(task),
      ...(previousAssigneeId ? { notifyUserIds: [previousAssigneeId] } : {}),
    });
    if (changes.assigneeId && changes.assigneeId !== previous.assigneeId) {
      this.events.emit('task.assigned', { actorId, orgId, projectId, entityId: taskId, assigneeId: changes.assigneeId });
    }
    return task;
  }

  // `position` is where the task ends up in the target column, counting from 0; past the end means last.
  // The other tasks of that column are renumbered, so positions stay in order.
  async move(
    actorId: string,
    orgId: string,
    projectId: string,
    taskId: string,
    version: number,
    target: { status: TaskStatus; position: number },
  ) {
    const { task, from } = await this.prisma.$transaction(async (tx) => {
      await this.lockProject(tx, orgId, projectId);
      const current = await tx.task.findFirst({ where: inProject(orgId, projectId, taskId), select: { status: true } });
      if (!current) throw taskNotFound();
      const others = await tx.task.findMany({
        where: { projectId, status: target.status, id: { not: taskId } },
        orderBy: [{ position: 'asc' }, { createdAt: 'asc' }],
        select: { id: true, position: true },
      });
      const position = Math.max(0, Math.min(target.position, others.length));
      const moved = await this.updateIfVersion(tx, orgId, projectId, taskId, version, { status: target.status, position });
      for (const [index, other] of others.entries()) {
        const expected = index < position ? index : index + 1;
        if (other.position !== expected) await tx.task.update({ where: { id: other.id }, data: { position: expected } });
      }
      return { task: moved, from: current.status };
    });
    this.events.emit('task.moved', { actorId, orgId, projectId, entityId: taskId, from, to: task.status, position: task.position, version: task.version, });
    return task;
  }

  async remove(actorId: string, orgId: string, projectId: string, taskId: string) {
    const existing = await this.prisma.task.findFirst({ where: inProject(orgId, projectId, taskId), select: { assigneeId: true } });
    if (!existing) throw taskNotFound();
    try {
      await this.prisma.task.delete({ where: inProject(orgId, projectId, taskId) });
    } catch (error) {
      if (hasPrismaCode(error, 'P2025')) throw taskNotFound();
      throw error;
    }
    this.events.emit('task.deleted', {
      actorId,
      orgId,
      projectId,
      entityId: taskId,
      ...(existing.assigneeId ? { notifyUserIds: [existing.assigneeId] } : {}),
    });
    await this.attachments.removeTask(orgId, projectId, taskId);
  }

  // Writes only if the task still has the version the caller saw, and raises the version by one.
  private async updateIfVersion(
    db: Prisma.TransactionClient,
    orgId: string,
    projectId: string,
    taskId: string,
    version: number,
    data: Prisma.TaskUncheckedUpdateInput,
  ) {
    try {
      return await db.task.update({
        where: { ...inProject(orgId, projectId, taskId), version },
        data: { ...data, version: { increment: 1 } },
      });
    } catch (error) {
      if (!hasPrismaCode(error, 'P2025')) throw error;
      const exists = await db.task.findFirst({ where: inProject(orgId, projectId, taskId), select: { id: true } });
      throw exists ? versionConflict() : taskNotFound();
    }
  }

  // Creating and moving tasks take this lock, so two of them cannot end up in the same position.
  private async lockProject(tx: Prisma.TransactionClient, orgId: string, projectId: string) {
    const rows = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "Project" WHERE id = ${projectId} AND "orgId" = ${orgId} FOR UPDATE`;
    if (rows.length === 0) throw projectNotFound();
  }

  private async assertCanBeAssigned(orgId: string, userId: string) {
    const membership = await this.prisma.membership.findUnique({
      where: { userId_orgId: { userId, orgId } },
      select: { userId: true },
    });
    if (!membership) {
      throw new BadRequestException({ code: 'ASSIGNEE_NOT_MEMBER', message: 'The assignee is not a member of the organization' });
    }
  }
}

function snapshot(task: {
  id: string;
  projectId: string;
  title: string;
  description: string | null;
  status: TaskSnapshot['status'];
  dueDate: Date | null;
  assigneeId: string | null;
  position: number;
  version: number;
  createdAt: Date;
}): TaskSnapshot {
  return {
    id: task.id,
    projectId: task.projectId,
    title: task.title,
    description: task.description,
    status: task.status,
    dueDate: task.dueDate?.toISOString() ?? null,
    assigneeId: task.assigneeId,
    position: task.position,
    version: task.version,
    createdAt: task.createdAt.toISOString(),
  };
}
