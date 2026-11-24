import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { Test } from '@nestjs/testing';
import { AnalyticsModule } from '../src/analytics/analytics.module.js';
import { AnalyticsService } from '../src/analytics/analytics.service.js';
import { ActivityReportQueryDto } from '../src/analytics/dto/activity-report-query.dto.js';
import type { Prisma } from '../src/generated/prisma/client.js';
import { PrismaService } from '../src/prisma/prisma.service.js';

describe('AnalyticsService with PostgreSQL', () => {
  let service: AnalyticsService;
  let prisma: PrismaService;
  const prefix = `analytics-${randomUUID()}`;
  const orgIds: string[] = [];
  const newOrg = () => {
    const id = randomUUID();
    orgIds.push(id);
    return id;
  };
  const makeUser = (suffix: string) =>
    prisma.user.create({ data: { email: `${prefix}-${suffix}@example.com`, displayName: `User ${suffix}` } });
  const log = (orgId: string, event: string, when: string, extra: Partial<Prisma.ActivityLogUncheckedCreateInput> = {}) => {
    const [entityType, action] = event.split('.') as [string, string];
    return { orgId, entityType, action, entityId: randomUUID(), createdAt: new Date(when), ...extra };
  };
  const moved = (orgId: string, from: string, to: string, when: string, userId?: string) =>
    log(orgId, 'task.moved', when, { details: { from, to }, userId });
  const report = (orgId: string, query: Partial<ActivityReportQueryDto> = {}) =>
    service.activityReport(orgId, Object.assign(new ActivityReportQueryDto(), query));
  const activeDays = (result: Awaited<ReturnType<typeof report>>) =>
    result.byDay.filter(({ activities }) => activities > 0).map(({ date, activities }) => [date, activities]);
  const rejectionCode = async (promise: Promise<unknown>) => {
    const error = await promise.then(
      () => undefined,
      (caught: { getResponse?: () => { code?: string } }) => caught,
    );
    return error?.getResponse?.().code;
  };
  const march = { from: new Date('2026-03-09T00:00:00.000Z'), to: new Date('2026-03-14T00:00:00.000Z') };

  beforeAll(async () => {
    const url = process.env.TEST_DATABASE_URL;
    if (!url || !new URL(url).pathname.endsWith('_test')) {
      throw new Error('TEST_DATABASE_URL must point to a dedicated database whose name ends in _test');
    }
    process.env.DATABASE_URL = url;
    const module = await Test.createTestingModule({ imports: [AnalyticsModule] }).compile();
    await module.init();
    service = module.get(AnalyticsService);
    prisma = module.get(PrismaService, { strict: false });
  });

  afterAll(async () => {
    if (!prisma) return;
    try {
      await prisma.activityLog.deleteMany({ where: { orgId: { in: orgIds } } });
      await prisma.user.deleteMany({ where: { email: { startsWith: prefix } } });
    } finally {
      await prisma.$disconnect();
    }
  });

  it('counts created tasks, tasks moved into DONE from another column, comments and every action', async () => {
    const orgId = newOrg();
    const noon = '2026-03-10T12:00:00.000Z';
    await prisma.activityLog.createMany({
      data: [
        log(orgId, 'task.created', noon),
        log(orgId, 'task.created', noon),
        moved(orgId, 'TODO', 'IN_PROGRESS', noon),
        moved(orgId, 'IN_PROGRESS', 'DONE', noon), // closed
        moved(orgId, 'TODO', 'DONE', noon), // closed
        moved(orgId, 'DONE', 'DONE', noon), // reorder inside DONE, not a closing
        moved(orgId, 'DONE', 'TODO', noon), // reopened
        log(orgId, 'comment.created', noon),
        log(orgId, 'comment.deleted', noon),
        log(orgId, 'project.created', noon),
      ],
    });

    const result = await report(orgId, march);

    expect(result.totals).toEqual({ activities: 10, tasksCreated: 2, tasksCompleted: 2, commentsCreated: 1 });
  });

  it('returns every day of the period oldest first, with zeros for the days without activity', async () => {
    const orgId = newOrg();
    await prisma.activityLog.createMany({
      data: [
        log(orgId, 'task.created', '2026-03-10T08:00:00.000Z'),
        log(orgId, 'task.created', '2026-03-10T20:00:00.000Z'),
        log(orgId, 'task.created', '2026-03-12T09:00:00.000Z'),
      ],
    });

    const result = await report(orgId, march);

    expect(result.byDay.map(({ date, activities }) => [date, activities])).toEqual([
      ['2026-03-09', 0],
      ['2026-03-10', 2],
      ['2026-03-11', 0],
      ['2026-03-12', 1],
      ['2026-03-13', 0],
    ]);
    expect(result.byDay[0]).toEqual({ date: '2026-03-09', activities: 0, tasksCreated: 0, tasksCompleted: 0, commentsCreated: 0 });
    expect(result.totals.activities).toBe(3);
  });

  it('includes the instant of "from" and leaves out the instant of "to"', async () => {
    const orgId = newOrg();
    await prisma.activityLog.createMany({
      data: [
        log(orgId, 'task.created', '2026-03-09T23:59:59.999Z'), // 1 ms before the period
        log(orgId, 'task.created', '2026-03-10T00:00:00.000Z'), // exactly "from"
        log(orgId, 'task.created', '2026-03-10T23:59:59.999Z'), // last millisecond
        log(orgId, 'task.created', '2026-03-11T00:00:00.000Z'), // exactly "to"
      ],
    });

    const result = await report(orgId, { from: new Date('2026-03-10T00:00:00.000Z'), to: new Date('2026-03-11T00:00:00.000Z') });

    expect(result.totals.activities).toBe(2);
    expect(result.byDay.map(({ date }) => date)).toEqual(['2026-03-10']);
  });

  it('starts each day at midnight of the requested time zone', async () => {
    const orgId = newOrg();
    await prisma.activityLog.createMany({
      data: [
        log(orgId, 'task.created', '2026-03-10T23:30:00.000Z'), // 00:30 of the 11th in Rome (UTC+1)
        log(orgId, 'task.created', '2026-07-01T22:30:00.000Z'), // 00:30 of the 2nd in Rome (UTC+2, summer)
        log(orgId, 'task.created', '2026-03-10T05:00:00.000Z'), // 22:00 of the 9th in Los Angeles (UTC-7)
      ],
    });
    const winter = { from: new Date('2026-03-09T00:00:00.000Z'), to: new Date('2026-03-13T00:00:00.000Z') };
    const summer = { from: new Date('2026-06-30T00:00:00.000Z'), to: new Date('2026-07-03T00:00:00.000Z') };

    expect(activeDays(await report(orgId, winter))).toEqual([['2026-03-10', 2]]);
    expect(activeDays(await report(orgId, { ...winter, timeZone: 'Europe/Rome' }))).toEqual([['2026-03-10', 1], ['2026-03-11', 1]]);
    expect(activeDays(await report(orgId, { ...winter, timeZone: 'America/Los_Angeles' }))).toEqual([['2026-03-09', 1], ['2026-03-10', 1]]);
    expect(activeDays(await report(orgId, summer))).toEqual([['2026-07-01', 1]]);
    expect(activeDays(await report(orgId, { ...summer, timeZone: 'Europe/Rome' }))).toEqual([['2026-07-02', 1]]);
    expect((await report(orgId, { ...winter, timeZone: 'Europe/Rome' })).timeZone).toBe('Europe/Rome');
  });

  it('answers INVALID_TIME_ZONE for a name the database does not know, offsets included', async () => {
    const orgId = newOrg();

    for (const timeZone of ['Nowhere/City', '+01:00', '', 'Europe/Rome; drop table']) {
      expect(await rejectionCode(report(orgId, { ...march, timeZone }))).toBe('INVALID_TIME_ZONE');
    }
  });

  it('answers INVALID_RANGE for an empty, reversed or too long period, and takes exactly 366 days', async () => {
    const orgId = newOrg();
    const from = new Date('2025-01-01T00:00:00.000Z');
    const at = (days: number, extraMs = 0) => new Date(from.getTime() + days * 86_400_000 + extraMs);

    expect(await rejectionCode(report(orgId, { from, to: from }))).toBe('INVALID_RANGE');
    expect(await rejectionCode(report(orgId, { from: at(1), to: from }))).toBe('INVALID_RANGE');
    expect(await rejectionCode(report(orgId, { from, to: at(366, 1) }))).toBe('INVALID_RANGE');
    expect((await report(orgId, { from, to: at(366) })).byDay).toHaveLength(366);
  });

  it('covers the last 30 days up to now when no period is given', async () => {
    const orgId = newOrg();
    const before = Date.now();

    const result = await report(orgId);

    expect(result.to.getTime()).toBeGreaterThanOrEqual(before);
    expect(result.to.getTime()).toBeLessThan(before + 10_000);
    expect(result.to.getTime() - result.from.getTime()).toBe(30 * 86_400_000);
    expect(result.timeZone).toBe('UTC');
    expect(result.byDay.length).toBeGreaterThanOrEqual(30);
  });

  it('counts only the organization asked, even for a user active in two of them', async () => {
    const [mine, theirs] = [newOrg(), newOrg()];
    const worker = await makeUser('two-orgs');
    const noon = '2026-03-10T12:00:00.000Z';
    await prisma.activityLog.createMany({
      data: [
        log(mine, 'task.created', noon, { userId: worker.id }),
        log(theirs, 'task.created', noon, { userId: worker.id }),
        log(theirs, 'task.created', noon, { userId: worker.id }),
        moved(theirs, 'TODO', 'DONE', noon, worker.id),
      ],
    });

    const result = await report(mine, march);

    expect(result.totals).toEqual({ activities: 1, tasksCreated: 1, tasksCompleted: 0, commentsCreated: 0 });
    expect(result.byUser).toHaveLength(1);
    expect(result.byUser[0]).toMatchObject({ userId: worker.id, activities: 1 });
  });

  it('groups the actions by person, most active first, and keeps the actions of a deleted account in one bucket', async () => {
    const orgId = newOrg();
    const [busy, quiet] = await Promise.all([makeUser('busy'), makeUser('quiet')]);
    const noon = '2026-03-10T12:00:00.000Z';
    await prisma.activityLog.createMany({
      data: [
        log(orgId, 'task.created', noon, { userId: busy.id }),
        moved(orgId, 'TODO', 'DONE', noon, busy.id),
        log(orgId, 'comment.created', noon, { userId: busy.id }),
        log(orgId, 'task.created', noon), // from a deleted account
        log(orgId, 'comment.created', noon),
        log(orgId, 'task.created', noon, { userId: quiet.id }),
      ],
    });

    const result = await report(orgId, march);

    expect(result.byUser).toEqual([
      { userId: busy.id, displayName: 'User busy', activities: 3, tasksCreated: 1, tasksCompleted: 1, commentsCreated: 1 },
      { userId: null, displayName: null, activities: 2, tasksCreated: 1, tasksCompleted: 0, commentsCreated: 1 },
      { userId: quiet.id, displayName: 'User quiet', activities: 1, tasksCreated: 1, tasksCompleted: 0, commentsCreated: 0 },
    ]);
    expect(result.totals.activities).toBe(6);
  });

  it('returns plain numbers that survive JSON', async () => {
    const orgId = newOrg();
    await prisma.activityLog.create({ data: log(orgId, 'task.created', '2026-03-10T12:00:00.000Z') });

    const result = await report(orgId, march);
    const roundTrip = JSON.parse(JSON.stringify(result)) as typeof result;

    expect(typeof result.totals.activities).toBe('number');
    expect(roundTrip.byDay[1]).toEqual(result.byDay[1]);
    expect(roundTrip.totals).toEqual(result.totals);
  });
});
