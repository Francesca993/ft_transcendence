import { BadRequestException, Injectable } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { ActivityReportQueryDto } from './dto/activity-report-query.dto.js';
import type { ActivityCountsDto, DailyActivityDto, TaskStateCountsDto, UserActivityDto } from './dto/activity-report.dto.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const DEFAULT_SPAN_DAYS = 30;
const MAX_SPAN_DAYS = 366;

const COUNT_KEYS = ['activities', 'tasksCreated', 'tasksTodo', 'tasksStarted', 'tasksCompleted', 'commentsCreated'] as const;

const invalidRange = (message: string) => new BadRequestException({ code: 'INVALID_RANGE', message });

const counts = Prisma.sql`
  count(a.id)::int AS "activities",
  (count(*) FILTER (WHERE a."madeTask"))::int AS "tasksCreated",
  (count(*) FILTER (WHERE a."arrivedIn" = 'TODO'))::int AS "tasksTodo",
  (count(*) FILTER (WHERE a."arrivedIn" = 'IN_PROGRESS'))::int AS "tasksStarted",
  (count(*) FILTER (WHERE a."arrivedIn" = 'DONE'))::int AS "tasksCompleted",
  (count(*) FILTER (WHERE a."madeComment"))::int AS "commentsCreated"`;

const entries = (orgId: string, fromIso: string, toIso: string) => Prisma.sql`
  WITH arrival AS (
    SELECT DISTINCT ON (t.id) m.id, t.status, t."assigneeId"
    FROM "Project" p
    JOIN "Task" t ON t."projectId" = p.id
    JOIN "ActivityLog" m ON m."orgId" = p."orgId" AND m."entityType" = 'task' AND m."entityId" = t.id
      AND ((m.action = 'moved' AND m.details->>'to' = t.status::text AND m.details->>'from' <> t.status::text)
        OR (m.action = 'created' AND t.status = 'TODO'))
    WHERE p."orgId" = ${orgId}
    ORDER BY t.id, m."createdAt" DESC
  ),
  entry AS (
    SELECT a.id, a."userId", a."createdAt",
      arrival.status AS "arrivedIn",
      arrival."assigneeId",
      a.action = 'created' AND t.id IS NOT NULL AS "madeTask",
      a.action = 'created' AND c.id IS NOT NULL AS "madeComment"
    FROM "ActivityLog" a
    LEFT JOIN arrival ON arrival.id = a.id
    LEFT JOIN "Task" t ON a."entityType" = 'task' AND t.id = a."entityId"
    LEFT JOIN "Comment" c ON a."entityType" = 'comment' AND c.id = a."entityId"
    WHERE a."orgId" = ${orgId}
      AND a."createdAt" >= (${fromIso}::timestamptz AT TIME ZONE 'UTC')
      AND a."createdAt" < (${toIso}::timestamptz AT TIME ZONE 'UTC')
  )`;

// Reads the activity log of one organization; who may read it is decided by the guard.
// `createdAt` is a timestamp without zone that holds UTC, so every comparison converts explicitly.
@Injectable()
export class AnalyticsService {
  constructor(private readonly prisma: PrismaService) {}

  async activityReport(orgId: string, query: ActivityReportQueryDto) {
    const to = query.to ?? new Date();
    const from = query.from ?? new Date(to.getTime() - DEFAULT_SPAN_DAYS * DAY_MS);
    const timeZone = query.timeZone ?? 'UTC';
    if (from >= to) throw invalidRange('"from" must be before "to"');
    if (to.getTime() - from.getTime() > MAX_SPAN_DAYS * DAY_MS) {
      throw invalidRange(`The period cannot be longer than ${MAX_SPAN_DAYS} days`);
    }
    await this.assertTimeZone(timeZone);

    const [fromIso, toIso] = [from.toISOString(), to.toISOString()];
    const period = entries(orgId, fromIso, toIso);
    // One snapshot for both queries: what the days count and no person holds is unassigned.
    const [byDay, byUser] = await this.prisma.$transaction(
      [
        this.prisma.$queryRaw<DailyActivityDto[]>`
          ${period}
          SELECT to_char(day.d, 'YYYY-MM-DD') AS "date", ${counts}
          FROM generate_series(
            date_trunc('day', ${fromIso}::timestamptz AT TIME ZONE ${timeZone}::text),
            date_trunc('day', (${toIso}::timestamptz - interval '1 millisecond') AT TIME ZONE ${timeZone}::text),
            interval '1 day') AS day(d)
          LEFT JOIN entry a
            ON date_trunc('day', (a."createdAt" AT TIME ZONE 'UTC') AT TIME ZONE ${timeZone}::text) = day.d
          GROUP BY day.d
          ORDER BY day.d`,
        this.prisma.$queryRaw<UserActivityDto[]>`
          ${period},
          share AS (
            SELECT "userId", id, "madeTask", "madeComment", NULL::"TaskStatus" AS "arrivedIn" FROM entry
            UNION ALL
            SELECT "assigneeId", NULL, false, false, "arrivedIn" FROM entry
            WHERE "arrivedIn" IS NOT NULL AND "assigneeId" IS NOT NULL
          )
          SELECT a."userId" AS "userId", u."displayName" AS "displayName", ${counts}
          FROM share a
          LEFT JOIN "User" u ON u.id = a."userId"
          GROUP BY a."userId", u."displayName"
          ORDER BY count(a.id) DESC, a."userId" NULLS LAST`,
      ],
      { isolationLevel: 'RepeatableRead' },
    );
    const totals = total(byDay);
    return { from, to, timeZone, totals, byDay, byUser, unassigned: unassigned(totals, byUser) };
  }

  // Postgres decides which names are valid.
  private async assertTimeZone(timeZone: string) {
    const known = await this.prisma.$queryRaw<unknown[]>`SELECT 1 FROM pg_timezone_names WHERE name = ${timeZone}::text`;
    if (known.length === 0) {
      throw new BadRequestException({ code: 'INVALID_TIME_ZONE', message: `Unknown time zone "${timeZone}"` });
    }
  }
}

function total(days: ActivityCountsDto[]): ActivityCountsDto {
  const sum = { activities: 0, tasksCreated: 0, tasksTodo: 0, tasksStarted: 0, tasksCompleted: 0, commentsCreated: 0 };
  for (const day of days) for (const key of COUNT_KEYS) sum[key] += day[key];
  return sum;
}

function unassigned({ tasksTodo, tasksStarted, tasksCompleted }: ActivityCountsDto, people: UserActivityDto[]): TaskStateCountsDto {
  const rest = { tasksTodo, tasksStarted, tasksCompleted };
  for (const person of people) {
    rest.tasksTodo -= person.tasksTodo;
    rest.tasksStarted -= person.tasksStarted;
    rest.tasksCompleted -= person.tasksCompleted;
  }
  return rest;
}
