import { Injectable } from '@nestjs/common';
import { organizationNotFound, projectNotFound } from '../common/domain-errors.js';
import { hasPrismaCode } from '../common/prisma-errors.js';
import { EventBus } from '../events/event-bus.js';
import { AttachmentStorage } from '../files/attachment-storage.js';
import { PrismaService } from '../prisma/prisma.service.js';

export interface ProjectInput {
  name: string;
  description?: string | null;
}

// Every method takes the organization together with the project: a project of another organization
// is "not found", so a member of one organization cannot reach the projects of another by guessing an id.
// Who may call these methods is decided by the permission guard, not here. Every event is emitted after the write.
@Injectable()
export class ProjectsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly events: EventBus,
    private readonly attachments: AttachmentStorage,
  ) {}

  async create(actorId: string, orgId: string, input: ProjectInput) {
    try {
      const project = await this.prisma.project.create({ data: { orgId, ...input } });
      this.events.emit('project.created', { actorId, orgId, entityId: project.id });
      return project;
    } catch (error) {
      if (hasPrismaCode(error, 'P2003')) throw organizationNotFound();
      throw error;
    }
  }

  listForOrganization(orgId: string) {
    return this.prisma.project.findMany({ where: { orgId }, orderBy: { createdAt: 'asc' } });
  }

  async get(orgId: string, projectId: string) {
    const project = await this.prisma.project.findFirst({ where: { id: projectId, orgId } });
    if (!project) throw projectNotFound();
    return project;
  }

  async update(actorId: string, orgId: string, projectId: string, input: Partial<ProjectInput>) {
    try {
      const project = await this.prisma.project.update({ where: { id: projectId, orgId }, data: input });
      this.events.emit('project.updated', { actorId, orgId, entityId: projectId });
      return project;
    } catch (error) {
      if (hasPrismaCode(error, 'P2025')) throw projectNotFound();
      throw error;
    }
  }

  async remove(actorId: string, orgId: string, projectId: string) {
    try {
      await this.prisma.project.delete({ where: { id: projectId, orgId } });
    } catch (error) {
      if (hasPrismaCode(error, 'P2025')) throw projectNotFound();
      throw error;
    }
    this.events.emit('project.deleted', { actorId, orgId, entityId: projectId });
    await this.attachments.removeProject(orgId, projectId);
  }
}
