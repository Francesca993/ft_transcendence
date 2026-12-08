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
  const log = (orgId: string, event: string, when: string, extra: { userId?: string; entityId?: string; details?: Prisma.InputJsonObject } = {}) => {
    const [entityType, action] = event.split('.') as [string, string];
    return { orgId, entityType, action, entityId: randomUUID(), createdAt: new Date(when), ...extra };
  };
  const moved = (orgId: string, from: string, to: string, when: string, userId?: string) =>
    log(orgId, 'task.moved', when, { details: { from, to }, userId });
  const projects = new Map<string, string>();
  const projectOf = async (orgId: string) => {
    let id = projects.get(orgId);
    if (!id) {
      const org = await prisma.organization.create({
        data: { id: orgId, name: prefix, projects: { create: { name: 'Project' } } },
        include: { projects: true },
      });
      id = org.projects[0]!.id;
      projects.set(orgId, id);
    }
    return id;
  };
  const seed = async (rows: ReturnType<typeof log>[], assignees: Record<string, string> = {}) => {
    const tasks = new Map<string, { orgId: string; status: string }>();
    for (const row of [...rows].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())) {
      if (row.entityType !== 'task') continue;
      const to = (row.details as { to?: string } | undefined)?.to;
      tasks.set(row.entityId, { orgId: row.orgId, status: to ?? tasks.get(row.entityId)?.status ?? 'TODO' });
    }
    for (const [id, { orgId, status }] of tasks) {
      await prisma.task.create({ data: { id, projectId: await projectOf(orgId), title: 'Task', position: 0, status: status as 'TODO', assigneeId: assignees[id] } });
    }
    for (const row of rows.filter(({ entityType, action }) => entityType === 'comment' && action === 'created')) {
      const task = await prisma.task.create({ data: { projectId: await projectOf(row.orgId), title: 'Commented', position: 0 } });
      await prisma.comment.create({ data: { id: row.entityId, taskId: task.id, text: 'text' } });
    }
    await prisma.activityLog.createMany({ data: rows });
  };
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
      await prisma.organization.deleteMany({ where: { id: { in: orgIds } } });
      await prisma.user.deleteMany({ where: { email: { startsWith: prefix } } });
    } finally {
      await prisma.$disconnect();
    }
  });

  it('counts created tasks, comments and every action', async () => {
    const orgId = newOrg();
    const noon = '2026-03-10T12:00:00.000Z';
    await seed([
      log(orgId, 'task.created', noon),
      log(orgId, 'task.created', noon),
      log(orgId, 'comment.created', noon),
      log(orgId, 'comment.deleted', noon),
      log(orgId, 'project.created', noon),
    ]);

    const result = await report(orgId, march);

    expect(result.totals).toEqual({ activities: 5, tasksCreated: 2, tasksTodo: 2, tasksStarted: 0, tasksCompleted: 0, commentsCreated: 1 });
  });

  it('counts a task once, in the column it is in now, on the day of its latest arrival', async () => {
    const orgId = newOrg();
    const at = (day: number, hour = 12) => `2026-03-${String(day).padStart(2, '0')}T${hour}:00:00.000Z`;
    const move = (entityId: string, from: string, to: string, when: string) =>
      log(orgId, 'task.moved', when, { entityId, details: { from, to } });
    const [bounced, started, reopened, early, redone] = Array.from({ length: 5 }, () => randomUUID());
    await seed([
      move(bounced!, 'TODO', 'IN_PROGRESS', at(10)),
      move(bounced!, 'IN_PROGRESS', 'DONE', at(10, 13)),
      move(bounced!, 'DONE', 'IN_PROGRESS', at(10, 14)),
      move(bounced!, 'IN_PROGRESS', 'DONE', at(11)),
      move(bounced!, 'DONE', 'DONE', at(12)), // reordered inside DONE
      move(started!, 'TODO', 'IN_PROGRESS', at(12)),
      move(reopened!, 'TODO', 'DONE', at(10)),
      move(reopened!, 'DONE', 'TODO', at(11)),
      log(orgId, 'task.created', at(9), { entityId: reopened! }),
      move(early!, 'TODO', 'DONE', at(2)), // before the period, and still there
      move(redone!, 'TODO', 'DONE', at(10)),
      move(redone!, 'DONE', 'TODO', '2026-04-01T12:00:00.000Z'),
      move(redone!, 'TODO', 'DONE', '2026-04-02T12:00:00.000Z'), // its latest arrival is after the period
    ]);

    const result = await report(orgId, march);

    expect(result.totals).toMatchObject({ activities: 10, tasksTodo: 1, tasksStarted: 1, tasksCompleted: 1 });
    expect(
      result.byDay.filter((d) => d.tasksTodo || d.tasksStarted || d.tasksCompleted).map((d) => [d.date, d.tasksTodo, d.tasksStarted, d.tasksCompleted]),
    ).toEqual([
      ['2026-03-11', 1, 0, 1],
      ['2026-03-12', 0, 1, 0],
    ]);
  });

  it('does not count a task in a column the log never saw it enter, not even through its creation', async () => {
    const orgId = newOrg();
    const task = randomUUID();
    await seed([
      log(orgId, 'task.created', '2026-03-10T11:00:00.000Z', { entityId: task }),
      log(orgId, 'task.moved', '2026-03-10T12:00:00.000Z', { entityId: task, details: { from: 'TODO', to: 'IN_PROGRESS' } }),
    ]);
    // The row of the move to DONE was lost.
    await prisma.task.update({ where: { id: task }, data: { status: 'DONE' } });

    expect((await report(orgId, march)).totals).toMatchObject({ activities: 2, tasksTodo: 0, tasksStarted: 0, tasksCompleted: 0 });
  });

  it('stops counting tasks and comments once they are deleted, but keeps the actions', async () => {
    const orgId = newOrg();
    const noon = '2026-03-10T12:00:00.000Z';
    const task = randomUUID();
    await seed([
      log(orgId, 'task.created', noon, { entityId: task }),
      log(orgId, 'task.moved', noon, { entityId: task, details: { from: 'TODO', to: 'DONE' } }),
      log(orgId, 'comment.created', noon),
    ]);
    expect((await report(orgId, march)).totals).toEqual({ activities: 3, tasksCreated: 1, tasksTodo: 0, tasksStarted: 0, tasksCompleted: 1, commentsCreated: 1 });

    await prisma.task.deleteMany({ where: { project: { orgId } } });

    expect((await report(orgId, march)).totals).toEqual({ activities: 3, tasksCreated: 0, tasksTodo: 0, tasksStarted: 0, tasksCompleted: 0, commentsCreated: 0 });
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
    expect(result.byDay[0]).toEqual({ date: '2026-03-09', activities: 0, tasksCreated: 0, tasksTodo: 0, tasksStarted: 0, tasksCompleted: 0, commentsCreated: 0 });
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
    const [here, there, done] = [randomUUID(), randomUUID(), randomUUID()];
    await seed(
      [
        log(mine, 'task.created', noon, { userId: worker.id, entityId: here }),
        log(theirs, 'task.created', noon, { userId: worker.id, entityId: there }),
        log(theirs, 'task.created', noon, { userId: worker.id }),
        log(theirs, 'task.moved', noon, { userId: worker.id, entityId: done, details: { from: 'TODO', to: 'DONE' } }),
      ],
      { [here]: worker.id, [there]: worker.id, [done]: worker.id },
    );

    const result = await report(mine, march);

    expect(result.totals).toEqual({ activities: 1, tasksCreated: 1, tasksTodo: 1, tasksStarted: 0, tasksCompleted: 0, commentsCreated: 0 });
    expect(result.byUser).toHaveLength(1);
    expect(result.byUser[0]).toMatchObject({ userId: worker.id, activities: 1, tasksTodo: 1, tasksCompleted: 0 });
  });

  it('groups the actions by person, most active first, and keeps the actions of a deleted account in one bucket', async () => {
    const orgId = newOrg();
    const [busy, quiet] = await Promise.all([makeUser('busy'), makeUser('quiet')]);
    const noon = '2026-03-10T12:00:00.000Z';
    await seed([
      log(orgId, 'task.created', noon, { userId: busy.id }),
      moved(orgId, 'TODO', 'DONE', noon, busy.id),
      log(orgId, 'comment.created', noon, { userId: busy.id }),
      log(orgId, 'task.created', noon), // from a deleted account
      log(orgId, 'comment.created', noon),
      log(orgId, 'task.created', noon, { userId: quiet.id }),
    ]);
    const none = { tasksTodo: 0, tasksStarted: 0, tasksCompleted: 0 };

    const result = await report(orgId, march);

    expect(result.byUser).toEqual([
      { userId: busy.id, displayName: 'User busy', activities: 3, tasksCreated: 1, ...none, commentsCreated: 1 },
      { userId: null, displayName: null, activities: 2, tasksCreated: 1, ...none, commentsCreated: 1 },
      { userId: quiet.id, displayName: 'User quiet', activities: 1, tasksCreated: 1, ...none, commentsCreated: 0 },
    ]);
    expect(result.totals.activities).toBe(6);
    expect(result.unassigned).toEqual({ tasksTodo: 3, tasksStarted: 0, tasksCompleted: 1 });
  });

  it('credits the columns to whoever the task is assigned to, not to who created or moved it', async () => {
    const orgId = newOrg();
    const [mover, owner] = await Promise.all([makeUser('mover'), makeUser('owner')]);
    const noon = '2026-03-10T12:00:00.000Z';
    const [todo, started, done, free] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
    const move = (entityId: string, to: string) =>
      log(orgId, 'task.moved', noon, { userId: mover.id, entityId, details: { from: 'TODO', to } });
    await seed(
      [
        log(orgId, 'task.created', noon, { userId: mover.id, entityId: todo }),
        move(started, 'IN_PROGRESS'),
        move(done, 'DONE'),
        move(free, 'DONE'),
      ],
      { [todo]: owner.id, [started]: owner.id, [done]: owner.id },
    );

    const result = await report(orgId, march);

    expect(result.byUser).toEqual([
      { userId: mover.id, displayName: 'User mover', activities: 4, tasksCreated: 1, tasksTodo: 0, tasksStarted: 0, tasksCompleted: 0, commentsCreated: 0 },
      { userId: owner.id, displayName: 'User owner', activities: 0, tasksCreated: 0, tasksTodo: 1, tasksStarted: 1, tasksCompleted: 1, commentsCreated: 0 },
    ]);
    expect(result.unassigned).toEqual({ tasksTodo: 0, tasksStarted: 0, tasksCompleted: 1 });
    expect(result.totals).toMatchObject({ activities: 4, tasksTodo: 1, tasksStarted: 1, tasksCompleted: 2 });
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
