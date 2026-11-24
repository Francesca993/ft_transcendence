import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { Test } from '@nestjs/testing';
import type { EventName } from '../src/events/domain-events.js';
import { EventBus } from '../src/events/event-bus.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { ProjectsModule } from '../src/projects/projects.module.js';
import { ProjectsService } from '../src/projects/projects.service.js';

const EVENTS: EventName[] = ['project.created', 'project.updated', 'project.deleted'];

describe('ProjectsService with PostgreSQL', () => {
  let service: ProjectsService;
  let prisma: PrismaService;
  let seen: { name: EventName; payload: unknown }[] = [];
  const prefix = `projects-${randomUUID()}`;
  const actorId = randomUUID();
  const makeOrg = (suffix: string) => prisma.organization.create({ data: { name: `${prefix}-${suffix}` } });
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
    const module = await Test.createTestingModule({ imports: [ProjectsModule] }).compile();
    await module.init();
    service = module.get(ProjectsService);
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
    } finally {
      await prisma.$disconnect();
    }
  });

  it('creates a project in the organization and emits project.created', async () => {
    const org = await makeOrg('create');

    const project = await service.create(actorId, org.id, { name: 'Website', description: 'Landing page' });

    expect(project).toMatchObject({ orgId: org.id, name: 'Website', description: 'Landing page' });
    expect(seen).toEqual([{ name: 'project.created', payload: { actorId, orgId: org.id, entityId: project.id } }]);
  });

  it('creates a project without a description', async () => {
    const org = await makeOrg('no-description');
    expect(await service.create(actorId, org.id, { name: 'Bare' })).toMatchObject({ description: null });
  });

  it('refuses to create a project in an unknown organization, without emitting', async () => {
    expect(await rejectionCode(service.create(actorId, randomUUID(), { name: 'Orphan' }))).toBe('ORGANIZATION_NOT_FOUND');
    expect(seen).toEqual([]);
  });

  it('lists only the projects of the organization, oldest first', async () => {
    const org = await makeOrg('list');
    const other = await makeOrg('list-other');
    const first = await service.create(actorId, org.id, { name: 'First' });
    const second = await service.create(actorId, org.id, { name: 'Second' });
    await service.create(actorId, other.id, { name: 'Hidden' });

    expect((await service.listForOrganization(org.id)).map(({ id }) => id)).toEqual([first.id, second.id]);
    expect(await service.listForOrganization(randomUUID())).toEqual([]);
  });

  it('reads a project only through its own organization', async () => {
    const org = await makeOrg('get');
    const other = await makeOrg('get-other');
    const project = await service.create(actorId, org.id, { name: 'Private' });

    expect(await service.get(org.id, project.id)).toMatchObject({ id: project.id });
    expect(await rejectionCode(service.get(other.id, project.id))).toBe('PROJECT_NOT_FOUND');
    expect(await rejectionCode(service.get(org.id, randomUUID()))).toBe('PROJECT_NOT_FOUND');
  });

  it('updates a project, can clear the description and emits project.updated', async () => {
    const org = await makeOrg('update');
    const project = await service.create(actorId, org.id, { name: 'Old', description: 'text' });
    seen = [];

    expect(await service.update(actorId, org.id, project.id, { name: 'New' })).toMatchObject({ name: 'New', description: 'text' });
    expect(await service.update(actorId, org.id, project.id, { description: null })).toMatchObject({ name: 'New', description: null });
    expect(seen.map(({ name }) => name)).toEqual(['project.updated', 'project.updated']);
    expect(seen[0]).toEqual({ name: 'project.updated', payload: { actorId, orgId: org.id, entityId: project.id } });
  });

  it('does not update or delete a project through another organization, and emits nothing', async () => {
    const org = await makeOrg('foreign');
    const other = await makeOrg('foreign-other');
    const project = await service.create(actorId, org.id, { name: 'Untouched' });
    seen = [];

    expect(await rejectionCode(service.update(actorId, other.id, project.id, { name: 'Hacked' }))).toBe('PROJECT_NOT_FOUND');
    expect(await rejectionCode(service.remove(actorId, other.id, project.id))).toBe('PROJECT_NOT_FOUND');
    expect(await prisma.project.findUnique({ where: { id: project.id } })).toMatchObject({ name: 'Untouched' });
    expect(seen).toEqual([]);
  });

  it('deletes a project and emits project.deleted, and answers PROJECT_NOT_FOUND the second time', async () => {
    const org = await makeOrg('remove');
    const project = await service.create(actorId, org.id, { name: 'Gone' });
    seen = [];

    await service.remove(actorId, org.id, project.id);

    expect(await prisma.project.findUnique({ where: { id: project.id } })).toBeNull();
    expect(seen).toEqual([{ name: 'project.deleted', payload: { actorId, orgId: org.id, entityId: project.id } }]);
    expect(await rejectionCode(service.remove(actorId, org.id, project.id))).toBe('PROJECT_NOT_FOUND');
    expect(seen).toHaveLength(1);
  });

  it('removes the projects of a deleted organization', async () => {
    const org = await makeOrg('cascade');
    await service.create(actorId, org.id, { name: 'One' });
    await prisma.organization.delete({ where: { id: org.id } });
    expect(await prisma.project.count({ where: { orgId: org.id } })).toBe(0);
  });
});
