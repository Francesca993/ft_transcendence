import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { Test } from '@nestjs/testing';
import { EventBus } from '../src/events/event-bus.js';
import type { EventName } from '../src/events/domain-events.js';
import { OrganizationsModule } from '../src/organizations/organizations.module.js';
import { OrganizationsService } from '../src/organizations/organizations.service.js';
import { PrismaService } from '../src/prisma/prisma.service.js';

const EVENTS: EventName[] = ['organization.created', 'organization.updated', 'organization.deleted', 'member.added', 'member.removed'];

describe('OrganizationsService with PostgreSQL', () => {
  let service: OrganizationsService;
  let prisma: PrismaService;
  let seen: { name: EventName; payload: unknown }[] = [];
  const prefix = `org-service-${randomUUID()}`;
  const makeUser = (suffix: string) =>
    prisma.user.create({ data: { email: `${prefix}-${suffix}@example.com`, displayName: 'Test User' } });
  const rejectionCode = async (promise: Promise<unknown>) => {
    const error = await promise.then(
      () => undefined,
      (caught: { getResponse?: () => { code?: string } }) => caught,
    );
    return error?.getResponse?.().code;
  };

  beforeAll(async () => {
    const url = process.env.TEST_DATABASE_URL;
    if (!url || !new URL(url).pathname.endsWith('_test')) {
      throw new Error('TEST_DATABASE_URL must point to a dedicated database whose name ends in _test');
    }
    process.env.DATABASE_URL = url;
    const module = await Test.createTestingModule({ imports: [OrganizationsModule] }).compile();
    await module.init();
    service = module.get(OrganizationsService);
    prisma = module.get(PrismaService, { strict: false });
    const bus = module.get(EventBus, { strict: false });
    for (const name of EVENTS) bus.on(name, (payload) => void seen.push({ name, payload }));
  });

  beforeEach(() => {
    seen = [];
  });

  afterAll(async () => {
    if (!prisma) return;
    try {
      await prisma.organization.deleteMany({ where: { name: { startsWith: prefix } } });
      await prisma.user.deleteMany({ where: { email: { startsWith: prefix } } });
    } finally {
      await prisma.$disconnect();
    }
  });

  it('creates an organization whose creator is its MODERATOR, and emits organization.created', async () => {
    const creator = await makeUser('create');
    const org = await service.create(creator.id, `${prefix}-create`);

    const memberships = await prisma.membership.findMany({ where: { orgId: org.id } });
    expect(memberships).toMatchObject([{ userId: creator.id, role: 'MODERATOR' }]);
    expect(seen).toEqual([{ name: 'organization.created', payload: { actorId: creator.id, orgId: org.id, entityId: org.id } }]);
  });

  it('lists only the organizations of the user, with the role of that user, oldest membership first', async () => {
    const user = await makeUser('list');
    const other = await makeUser('list-other');
    const first = await service.create(user.id, `${prefix}-list-first`);
    const second = await service.create(other.id, `${prefix}-list-second`);
    await service.addMember(other.id, second.id, user.id, 'GUEST');
    await service.create(other.id, `${prefix}-list-hidden`);

    const listed = await service.listForUser(user.id);
    expect(listed.map(({ id, role }) => ({ id, role }))).toEqual([
      { id: first.id, role: 'MODERATOR' },
      { id: second.id, role: 'GUEST' },
    ]);
  });

  it('reads and renames an organization, and answers ORGANIZATION_NOT_FOUND for an unknown one', async () => {
    const creator = await makeUser('rename');
    const org = await service.create(creator.id, `${prefix}-rename`);
    seen = [];

    expect(await service.get(org.id)).toMatchObject({ id: org.id, name: `${prefix}-rename` });
    expect(await service.rename(creator.id, org.id, `${prefix}-renamed`)).toMatchObject({ name: `${prefix}-renamed` });
    expect(seen).toEqual([{ name: 'organization.updated', payload: { actorId: creator.id, orgId: org.id, entityId: org.id } }]);

    expect(await rejectionCode(service.get(randomUUID()))).toBe('ORGANIZATION_NOT_FOUND');
    expect(await rejectionCode(service.rename(creator.id, randomUUID(), 'x'))).toBe('ORGANIZATION_NOT_FOUND');
    expect(await rejectionCode(service.remove(creator.id, randomUUID()))).toBe('ORGANIZATION_NOT_FOUND');
    expect(seen).toHaveLength(1);
  });

  it('deletes an organization with its memberships, keeps its users and emits organization.deleted', async () => {
    const creator = await makeUser('remove');
    const org = await service.create(creator.id, `${prefix}-remove`);
    seen = [];

    await service.remove(creator.id, org.id);

    expect(await prisma.organization.findUnique({ where: { id: org.id } })).toBeNull();
    expect(await prisma.membership.count({ where: { orgId: org.id } })).toBe(0);
    expect(await prisma.user.findUnique({ where: { id: creator.id } })).not.toBeNull();
    expect(seen).toEqual([
      { name: 'organization.deleted', payload: { actorId: creator.id, orgId: org.id, entityId: org.id, notifyUserIds: [creator.id] } },
    ]);
  });

  it('adds a MEMBER by default and emits member.added', async () => {
    const creator = await makeUser('add');
    const newcomer = await makeUser('add-newcomer');
    const org = await service.create(creator.id, `${prefix}-add`);
    seen = [];

    const membership = await service.addMember(creator.id, org.id, newcomer.id);

    expect(membership).toMatchObject({ userId: newcomer.id, orgId: org.id, role: 'MEMBER' });
    expect(seen).toEqual([{ name: 'member.added', payload: { actorId: creator.id, orgId: org.id, userId: newcomer.id } }]);
  });

  it('refuses a duplicate member, an unknown user and an unknown organization without emitting', async () => {
    const creator = await makeUser('add-errors');
    const org = await service.create(creator.id, `${prefix}-add-errors`);
    seen = [];

    expect(await rejectionCode(service.addMember(creator.id, org.id, creator.id))).toBe('MEMBER_ALREADY_EXISTS');
    expect(await rejectionCode(service.addMember(creator.id, org.id, randomUUID()))).toBe('USER_NOT_FOUND');
    expect(await rejectionCode(service.addMember(creator.id, randomUUID(), creator.id))).toBe('ORGANIZATION_NOT_FOUND');
    expect(seen).toEqual([]);
  });

  it('changes the role of a member and answers MEMBER_NOT_FOUND for someone who is not one', async () => {
    const creator = await makeUser('role');
    const member = await makeUser('role-member');
    const stranger = await makeUser('role-stranger');
    const org = await service.create(creator.id, `${prefix}-role`);
    await service.addMember(creator.id, org.id, member.id);

    expect(await service.changeRole(org.id, member.id, 'GUEST')).toMatchObject({ userId: member.id, role: 'GUEST' });
    expect(await rejectionCode(service.changeRole(org.id, stranger.id, 'GUEST'))).toBe('MEMBER_NOT_FOUND');
    expect(await rejectionCode(service.changeRole(randomUUID(), member.id, 'GUEST'))).toBe('ORGANIZATION_NOT_FOUND');
  });

  it('does not demote the last MODERATOR, but does once another one exists', async () => {
    const creator = await makeUser('last-demote');
    const other = await makeUser('last-demote-other');
    const org = await service.create(creator.id, `${prefix}-last-demote`);
    await service.addMember(creator.id, org.id, other.id);

    expect(await rejectionCode(service.changeRole(org.id, creator.id, 'MEMBER'))).toBe('LAST_MODERATOR');
    await service.changeRole(org.id, other.id, 'MODERATOR');
    expect(await service.changeRole(org.id, creator.id, 'MEMBER')).toMatchObject({ role: 'MEMBER' });
    expect(await prisma.membership.count({ where: { orgId: org.id, role: 'MODERATOR' } })).toBe(1);
  });

  it('removes a member and emits member.removed, and answers MEMBER_NOT_FOUND for someone who is not one', async () => {
    const creator = await makeUser('leave');
    const member = await makeUser('leave-member');
    const org = await service.create(creator.id, `${prefix}-leave`);
    await service.addMember(creator.id, org.id, member.id);
    seen = [];

    await service.removeMember(creator.id, org.id, member.id);

    expect(await prisma.membership.findMany({ where: { orgId: org.id } })).toMatchObject([{ userId: creator.id }]);
    expect(seen).toEqual([{ name: 'member.removed', payload: { actorId: creator.id, orgId: org.id, userId: member.id } }]);
    expect(await rejectionCode(service.removeMember(creator.id, org.id, member.id))).toBe('MEMBER_NOT_FOUND');
    expect(seen).toHaveLength(1);
  });

  it('takes a removed member off the tasks assigned to them in that organization only', async () => {
    const creator = await makeUser('unassign-creator');
    const member = await makeUser('unassign-member');
    const org = await service.create(creator.id, `${prefix}-unassign`);
    const other = await service.create(creator.id, `${prefix}-unassign-other`);
    await service.addMember(creator.id, org.id, member.id);
    await service.addMember(creator.id, other.id, member.id);
    const assign = async (orgId: string) => {
      const project = await prisma.project.create({ data: { orgId, name: 'Project' } });
      return prisma.task.create({ data: { projectId: project.id, title: 'task', position: 0, assigneeId: member.id } });
    };
    const here = await assign(org.id);
    const there = await assign(other.id);

    await service.removeMember(creator.id, org.id, member.id);

    expect(await prisma.task.findUniqueOrThrow({ where: { id: here.id } })).toMatchObject({ assigneeId: null, version: 2 });
    expect(await prisma.task.findUniqueOrThrow({ where: { id: there.id } })).toMatchObject({ assigneeId: member.id, version: 1 });
  });

  it('does not remove the last MODERATOR, but lets a MODERATOR leave once another one exists', async () => {
    const creator = await makeUser('last-remove');
    const other = await makeUser('last-remove-other');
    const org = await service.create(creator.id, `${prefix}-last-remove`);
    await service.addMember(creator.id, org.id, other.id, 'MODERATOR');
    seen = [];

    await service.removeMember(creator.id, org.id, creator.id);
    expect(await rejectionCode(service.removeMember(other.id, org.id, other.id))).toBe('LAST_MODERATOR');
    expect(await prisma.membership.count({ where: { orgId: org.id, role: 'MODERATOR' } })).toBe(1);
    expect(seen.map(({ name }) => name)).toEqual(['member.removed']);
  });

  it('keeps one MODERATOR in every organization whose only two moderators demote each other at the same time', async () => {
    const orgs = await Promise.all(
      Array.from({ length: 20 }, async (_, index) => {
        const first = await makeUser(`race-${index}-first`);
        const second = await makeUser(`race-${index}-second`);
        const org = await service.create(first.id, `${prefix}-race-${index}`);
        await service.addMember(first.id, org.id, second.id, 'MODERATOR');
        return { org, first, second };
      }),
    );

    const results = await Promise.allSettled(
      orgs.flatMap(({ org, first, second }) => [
        service.changeRole(org.id, first.id, 'MEMBER'),
        service.changeRole(org.id, second.id, 'MEMBER'),
      ]),
    );

    expect(results.filter(({ status }) => status === 'fulfilled')).toHaveLength(orgs.length);
    for (const { org } of orgs) {
      expect(await prisma.membership.count({ where: { orgId: org.id, role: 'MODERATOR' } })).toBe(1);
    }
  });
});
