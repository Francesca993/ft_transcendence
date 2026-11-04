import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { Test } from '@nestjs/testing';
import { PrismaModule } from '../src/prisma/prisma.module.js';
import { PrismaService } from '../src/prisma/prisma.service.js';

describe('organizations and memberships with PostgreSQL', () => {
  let prisma: PrismaService;
  const prefix = `organizations-${randomUUID()}`;
  const makeUser = (suffix: string) =>
    prisma.user.create({ data: { email: `${prefix}-${suffix}@example.com`, displayName: 'Test User' } });
  const makeOrg = (suffix: string) => prisma.organization.create({ data: { name: `${prefix}-${suffix}` } });

  beforeAll(async () => {
    const url = process.env.TEST_DATABASE_URL;
    if (!url || !new URL(url).pathname.endsWith('_test')) {
      throw new Error('TEST_DATABASE_URL must point to a dedicated database whose name ends in _test');
    }
    process.env.DATABASE_URL = url;
    const module = await Test.createTestingModule({ imports: [PrismaModule] }).compile();
    await module.init();
    prisma = module.get(PrismaService);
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

  it('gives a membership the MEMBER role and a join date by default', async () => {
    const user = await makeUser('default');
    const org = await makeOrg('default');
    const membership = await prisma.membership.create({ data: { userId: user.id, orgId: org.id } });
    expect(membership.role).toBe('MEMBER');
    expect(membership.joinedAt).toBeInstanceOf(Date);
  });

  it('allows one membership per user and organization, and the same user in two organizations', async () => {
    const user = await makeUser('unique');
    const first = await makeOrg('unique-first');
    const second = await makeOrg('unique-second');
    await prisma.membership.create({ data: { userId: user.id, orgId: first.id, role: 'MODERATOR' } });
    await expect(prisma.membership.create({ data: { userId: user.id, orgId: first.id } })).rejects.toThrow();
    await expect(prisma.membership.create({ data: { userId: user.id, orgId: second.id, role: 'GUEST' } })).resolves.toMatchObject({
      role: 'GUEST',
    });
  });

  it('rejects a membership for a user or an organization that does not exist', async () => {
    const user = await makeUser('dangling');
    const org = await makeOrg('dangling');
    await expect(prisma.membership.create({ data: { userId: user.id, orgId: randomUUID() } })).rejects.toThrow();
    await expect(prisma.membership.create({ data: { userId: randomUUID(), orgId: org.id } })).rejects.toThrow();
  });

  it('removes the memberships of a deleted organization and keeps its users', async () => {
    const user = await makeUser('org-cascade');
    const org = await makeOrg('org-cascade');
    await prisma.membership.create({ data: { userId: user.id, orgId: org.id } });
    await prisma.organization.delete({ where: { id: org.id } });
    expect(await prisma.membership.count({ where: { userId: user.id } })).toBe(0);
    expect(await prisma.user.findUnique({ where: { id: user.id } })).not.toBeNull();
  });

  it('removes the memberships of a deleted user and keeps its organizations', async () => {
    const user = await makeUser('user-cascade');
    const org = await makeOrg('user-cascade');
    await prisma.membership.create({ data: { userId: user.id, orgId: org.id } });
    await prisma.user.delete({ where: { id: user.id } });
    expect(await prisma.membership.count({ where: { orgId: org.id } })).toBe(0);
    expect(await prisma.organization.findUnique({ where: { id: org.id } })).not.toBeNull();
  });
});
