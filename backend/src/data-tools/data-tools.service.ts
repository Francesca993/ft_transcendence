import { BadRequestException, Injectable, type Type } from '@nestjs/common';
import { createValidationPipe } from '../common/pipes/validation.pipe.js';
import { EventBus } from '../events/event-bus.js';
import type { TaskStatus } from '../generated/prisma/enums.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { CreateProjectDto } from '../projects/dto/create-project.dto.js';
import { CreateTaskDto } from '../tasks/dto/create-task.dto.js';
import type { ExportedProjectDto } from './dto/export.dto.js';
import type { ImportResultDto } from './dto/import-result.dto.js';
import type { TransferFormat } from './dto/transfer-query.dto.js';
import { type Draft, type FileContent, UnreadableFile, readProjects, writeProjects } from './transfer-file.js';

export const MAX_IMPORT_BYTES = 2 * 1024 * 1024;
export const MAX_IMPORT_PROJECTS = 100;
export const MAX_IMPORT_TASKS = 1000;
const MAX_REPORTED_PROBLEMS = 50;

const rejected = (code: string, message: string, details?: string[]) =>
  new BadRequestException({ code, message, details });

interface ValidProject {
  data: CreateProjectDto;
  tasks: CreateTaskDto[];
}

@Injectable()
export class DataToolsService {
  private readonly validator = createValidationPipe();

  constructor(
    private readonly prisma: PrismaService,
    private readonly events: EventBus,
  ) {}

  async exportFile(orgId: string, format: TransferFormat): Promise<string> {
    return writeProjects(await this.projectsOf(orgId), format);
  }

  async importFile(actorId: string, orgId: string, format: TransferFormat, file: Buffer | undefined): Promise<ImportResultDto> {
    if (!file) throw rejected('IMPORT_FILE_REQUIRED', 'Send the file in the "file" field');
    const content = this.read(file, format);
    this.assertWithinLimits(content);
    const { projects, problems } = await this.validate(orgId, content);
    if (problems.length > 0) {
      throw rejected('IMPORT_INVALID', `Nothing was imported, the file has ${problems.length} problems`, problems.slice(0, MAX_REPORTED_PROBLEMS));
    }

    const created = await this.save(orgId, projects);
    for (const project of created) {
      this.events.emit('project.created', { actorId, orgId, entityId: project.id });
      for (const task of project.tasks) {
        this.events.emit('task.created', { actorId, orgId, projectId: project.id, entityId: task.id });
        if (task.assigneeId) this.events.emit('task.assigned', { actorId, orgId, projectId: project.id, entityId: task.id, assigneeId: task.assigneeId });
      }
    }
    return { projects: created.length, tasks: created.reduce((sum, project) => sum + project.tasks.length, 0) };
  }

  private async projectsOf(orgId: string): Promise<ExportedProjectDto[]> {
    const [projects] = await this.prisma.$transaction(
      [
        this.prisma.project.findMany({
          where: { orgId },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
          select: {
            name: true,
            description: true,
            tasks: {
              orderBy: [{ status: 'asc' }, { position: 'asc' }, { id: 'asc' }],
              select: { title: true, description: true, status: true, dueDate: true, assigneeId: true },
            },
          },
        }),
      ],
      { isolationLevel: 'RepeatableRead' },
    );
    return projects.map((project) => ({
      ...project,
      tasks: project.tasks.map((task) => ({ ...task, dueDate: task.dueDate?.toISOString() ?? null })),
    }));
  }

  private read(file: Buffer, format: TransferFormat): FileContent {
    try {
      return readProjects(new TextDecoder('utf-8', { fatal: true }).decode(file), format);
    } catch (error) {
      if (error instanceof UnreadableFile) throw rejected('IMPORT_UNREADABLE', error.message);
      if (error instanceof TypeError) throw rejected('IMPORT_UNREADABLE', 'The file is not UTF-8 text');
      throw error;
    }
  }

  private assertWithinLimits({ projects }: FileContent) {
    const tasks = projects.reduce((sum, project) => sum + project.tasks.length, 0);
    if (projects.length > MAX_IMPORT_PROJECTS || tasks > MAX_IMPORT_TASKS) {
      throw rejected('IMPORT_TOO_LARGE', `A file can hold ${MAX_IMPORT_PROJECTS} projects and ${MAX_IMPORT_TASKS} tasks at most`);
    }
  }

  private async validate(orgId: string, content: FileContent) {
    const problems = [...content.problems];
    if (content.projects.length === 0 && problems.length === 0) problems.push('The file has no project');

    const check = async <T>(draft: Draft, metatype: Type<T>) => {
      try {
        return (await this.validator.transform(draft.values, { type: 'body', metatype })) as T;
      } catch (error) {
        if (!(error instanceof BadRequestException)) throw error;
        const { details = [] } = error.getResponse() as { details?: string[] };
        problems.push(...details.map((detail) => `${draft.where}: ${detail}`));
        return undefined;
      }
    };

    const projects: ValidProject[] = [];
    const assigned: { where: string; userId: string }[] = [];
    for (const draft of content.projects) {
      const data = await check(draft, CreateProjectDto);
      const tasks: CreateTaskDto[] = [];
      for (const task of draft.tasks) {
        const valid = await check(task, CreateTaskDto);
        if (!valid) continue;
        tasks.push(valid);
        if (valid.assigneeId) assigned.push({ where: task.where, userId: valid.assigneeId });
      }
      if (data) projects.push({ data, tasks });
    }

    const members = await this.prisma.membership.findMany({
      where: { orgId, userId: { in: assigned.map(({ userId }) => userId) } },
      select: { userId: true },
    });
    const memberIds = new Set(members.map(({ userId }) => userId));
    for (const { where, userId } of assigned) {
      if (!memberIds.has(userId)) problems.push(`${where}: assigneeId is not a member of the organization`);
    }
    return { projects, problems };
  }

  private save(orgId: string, projects: ValidProject[]) {
    return this.prisma.$transaction(
      async (tx) => {
        const created: { id: string; tasks: { id: string; assigneeId: string | null }[] }[] = [];
        for (const { data, tasks } of projects) {
          const project = { orgId, name: data.name, description: data.description };
          const { id } = await tx.project.create({ data: project, select: { id: true } });
          const next: Record<TaskStatus, number> = { TODO: 0, IN_PROGRESS: 0, DONE: 0 };
          const rows = tasks.map((task) => {
            const { title, description, dueDate, assigneeId, status = 'TODO' } = task;
            return { projectId: id, title, description, dueDate, assigneeId, status, position: next[status]++ };
          });
          created.push({ id, tasks: await tx.task.createManyAndReturn({ data: rows, select: { id: true, assigneeId: true } }) });
        }
        return created;
      },
      { timeout: 20_000 },
    );
  }
}
