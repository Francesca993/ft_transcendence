import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { organizationNotFound } from '../common/domain-errors.js';
import { hasPrismaCode } from '../common/prisma-errors.js';
import { EventBus } from '../events/event-bus.js';
import { AttachmentStorage } from '../files/attachment-storage.js';
import { Prisma } from '../generated/prisma/client.js';
import type { OrgRole } from '../permissions/roles.js';
import { PrismaService } from '../prisma/prisma.service.js';

const memberNotFound = () => new NotFoundException({ code: 'MEMBER_NOT_FOUND', message: 'Member not found' });

@Injectable()
export class OrganizationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly events: EventBus,
    private readonly attachments: AttachmentStorage,
  ) {}

  async create(actorId: string, name: string) {
    const org = await this.prisma.organization.create({
      data: { name, memberships: { create: { userId: actorId, role: 'MODERATOR' } } },
    });
    this.events.emit('organization.created', { actorId, orgId: org.id, entityId: org.id });
    return org;
  }

  async listForUser(userId: string) {
    const memberships = await this.prisma.membership.findMany({
      where: { userId },
      include: { org: true },
      orderBy: { joinedAt: 'asc' },
    });
    return memberships.map(({ org, role }) => ({ ...org, role }));
  }

  async listMembers(orgId: string) {
    const memberships = await this.prisma.membership.findMany({
      where: { orgId },
      include: { user: { select: { displayName: true, avatarUrl: true } } },
      orderBy: { joinedAt: 'asc' },
    });
    return memberships.map(({ userId, role, joinedAt, user }) => ({ userId, role, joinedAt, ...user }));
  }

  async get(orgId: string) {
    const org = await this.prisma.organization.findUnique({ where: { id: orgId } });
    if (!org) throw organizationNotFound();
    return org;
  }

  async rename(actorId: string, orgId: string, name: string) {
    try {
      const org = await this.prisma.organization.update({ where: { id: orgId }, data: { name } });
      this.events.emit('organization.updated', { actorId, orgId, entityId: orgId });
      return org;
    } catch (error) {
      if (hasPrismaCode(error, 'P2025')) throw organizationNotFound();
      throw error;
    }
  }

  async remove(actorId: string, orgId: string) {
    const members = await this.prisma.membership.findMany({ where: { orgId }, select: { userId: true } });
    try {
      await this.prisma.organization.delete({ where: { id: orgId } });
    } catch (error) {
      if (hasPrismaCode(error, 'P2025')) throw organizationNotFound();
      throw error;
    }
    this.events.emit('organization.deleted', { actorId, orgId, entityId: orgId, notifyUserIds: members.map((member) => member.userId) });
    await this.attachments.removeOrganization(orgId);
  }

  async addMember(actorId: string, orgId: string, userId: string, role: OrgRole = 'MEMBER') {
    const membership = await this.prisma.$transaction(async (tx) => {
      await this.lockOrganization(tx, orgId);
      const user = await tx.user.findUnique({ where: { id: userId }, select: { id: true } });
      if (!user) throw new NotFoundException({ code: 'USER_NOT_FOUND', message: 'User not found' });
      try {
        return await tx.membership.create({ data: { orgId, userId, role } });
      } catch (error) {
        if (hasPrismaCode(error, 'P2002')) {
          throw new ConflictException({ code: 'MEMBER_ALREADY_EXISTS', message: 'User is already a member' });
        }
        throw error;
      }
    });
    this.events.emit('member.added', { actorId, orgId, userId });
    return membership;
  }

  async changeRole(orgId: string, userId: string, role: OrgRole) {
    return this.prisma.$transaction(async (tx) => {
      await this.lockOrganization(tx, orgId);
      const current = await this.findMembership(tx, orgId, userId);
      if (current.role === 'MODERATOR' && role !== 'MODERATOR') await this.assertAnotherModerator(tx, orgId);
      return tx.membership.update({ where: { userId_orgId: { userId, orgId } }, data: { role } });
    });
  }

  async removeMember(actorId: string, orgId: string, userId: string) {
    await this.prisma.$transaction(async (tx) => {
      await this.lockOrganization(tx, orgId);
      const current = await this.findMembership(tx, orgId, userId);
      if (current.role === 'MODERATOR') await this.assertAnotherModerator(tx, orgId);
      await tx.membership.delete({ where: { userId_orgId: { userId, orgId } } });
      await tx.task.updateMany({ where: { assigneeId: userId, project: { orgId } }, data: { assigneeId: null, version: { increment: 1 } } });
    });
    this.events.emit('member.removed', { actorId, orgId, userId });
  }

  private async lockOrganization(tx: Prisma.TransactionClient, orgId: string) {
    const rows = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "Organization" WHERE id = ${orgId} FOR UPDATE`;
    if (rows.length === 0) throw organizationNotFound();
  }

  private async findMembership(tx: Prisma.TransactionClient, orgId: string, userId: string) {
    const membership = await tx.membership.findUnique({ where: { userId_orgId: { userId, orgId } } });
    if (!membership) throw memberNotFound();
    return membership;
  }

  // Called when a moderator is about to stop being one, the count includes that moderator.
  private async assertAnotherModerator(tx: Prisma.TransactionClient, orgId: string) {
    const moderators = await tx.membership.count({ where: { orgId, role: 'MODERATOR' } });
    if (moderators <= 1) {
      throw new ConflictException({
        code: 'LAST_MODERATOR',
        message: 'An organization needs at least one moderator',
      });
    }
  }
}
