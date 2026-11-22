import { BadRequestException, Injectable } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { ActivityReportQueryDto } from './dto/activity-report-query.dto.js';
import type { ActivityCountsDto, DailyActivityDto, UserActivityDto } from './dto/activity-report.dto.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const DEFAULT_SPAN_DAYS = 30;
const MAX_SPAN_DAYS = 366;

const COUNT_KEYS = ['activities', 'tasksCreated', 'tasksCompleted', 'commentsCreated'] as const;

const invalidRange = (message: string) => new BadRequestException({ code: 'INVALID_RANGE', message });

// The counts of one group of rows of the log `a`
const counts = Prisma.sql`
  count(a.id)::int AS "activities",
  (count(a.id) FILTER (WHERE a."entityType" = 'task' AND a.action = 'created'))::int AS "tasksCreated",
  (count(a.id) FILTER (WHERE a."entityType" = 'task' AND a.action = 'moved'
    AND a.details->>'to' = 'DONE' AND a.details->>'from' <> 'DONE'))::int AS "tasksCompleted",
  (count(a.id) FILTER (WHERE a."entityType" = 'comment' AND a.action = 'created'))::int AS "commentsCreated"`;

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
    const inPeriod = Prisma.sql`
      a."orgId" = ${orgId}
      AND a."createdAt" >= (${fromIso}::timestamptz AT TIME ZONE 'UTC')
      AND a."createdAt" < (${toIso}::timestamptz AT TIME ZONE 'UTC')`;
    // One snapshot for both queries, so the days and the people add up to the same numbers.
    const [byDay, byUser] = await this.prisma.$transaction(
      [
        this.prisma.$queryRaw<DailyActivityDto[]>`
          SELECT to_char(day.d, 'YYYY-MM-DD') AS "date", ${counts}
          FROM generate_series(
            date_trunc('day', ${fromIso}::timestamptz AT TIME ZONE ${timeZone}::text),
            date_trunc('day', (${toIso}::timestamptz - interval '1 millisecond') AT TIME ZONE ${timeZone}::text),
            interval '1 day') AS day(d)
          LEFT JOIN "ActivityLog" a
            ON ${inPeriod}
            AND date_trunc('day', (a."createdAt" AT TIME ZONE 'UTC') AT TIME ZONE ${timeZone}::text) = day.d
          GROUP BY day.d
          ORDER BY day.d`,
        this.prisma.$queryRaw<UserActivityDto[]>`
          SELECT a."userId" AS "userId", u."displayName" AS "displayName", ${counts}
          FROM "ActivityLog" a
          LEFT JOIN "User" u ON u.id = a."userId"
          WHERE ${inPeriod}
          GROUP BY a."userId", u."displayName"
          ORDER BY count(a.id) DESC, a."userId" NULLS LAST`,
      ],
      { isolationLevel: 'RepeatableRead' },
    );
    return { from, to, timeZone, totals: total(byDay), byDay, byUser };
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
  const sum = { activities: 0, tasksCreated: 0, tasksCompleted: 0, commentsCreated: 0 };
  for (const day of days) for (const key of COUNT_KEYS) sum[key] += day[key];
  return sum;
}
