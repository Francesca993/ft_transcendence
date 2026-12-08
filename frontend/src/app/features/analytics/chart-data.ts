import { DailyActivity } from './analytics-api';

// beyond this many days one point per day is unreadable, so the days are summed by week
export const DAILY_LIMIT = 92;

export const SERIES = ['created', 'todo', 'started', 'completed'] as const;
export type Series = (typeof SERIES)[number];
export type Counts = Record<Series, number>;

export interface Point extends Counts {
  first: string;
  last: string;
}

const countsOf = (day: DailyActivity): Counts => ({
  created: day.tasksCreated,
  todo: day.tasksTodo,
  started: day.tasksStarted,
  completed: day.tasksCompleted,
});

function add(sum: Counts, counts: Counts): void {
  for (const key of SERIES) sum[key] += counts[key];
}

const toPoint = (day: DailyActivity): Point => ({
  first: day.date,
  last: day.date,
  ...countsOf(day),
});

export function toPoints(days: DailyActivity[]): Point[] {
  if (days.length <= DAILY_LIMIT) return days.map(toPoint);
  const weeks: Point[] = [];
  for (const day of days) {
    const week = weeks.at(-1);
    if (!week || utcDay(day.date).getUTCDay() === 1) {
      weeks.push(toPoint(day));
    } else {
      week.last = day.date;
      add(week, countsOf(day));
    }
  }
  return weeks;
}

export interface Month extends Counts {
  // YYYY-MM
  key: string;
  days: (Counts & { date: string })[];
}

export function toMonths(days: DailyActivity[]): Month[] {
  const months: Month[] = [];
  for (const day of [...days].reverse()) {
    const key = day.date.slice(0, 7);
    let month = months.at(-1);
    if (month?.key !== key) {
      month = { key, created: 0, todo: 0, started: 0, completed: 0, days: [] };
      months.push(month);
    }
    const counts = countsOf(day);
    add(month, counts);
    if (SERIES.some((series) => counts[series])) month.days.push({ date: day.date, ...counts });
  }
  return months;
}

export function utcDay(date: string): Date {
  return new Date(`${date}T00:00:00Z`);
}

export function ticks(max: number): number[] {
  const top = Math.max(max, 1);
  const rough = top / 4;
  const magnitude = 10 ** Math.floor(Math.log10(rough));
  const nice = [1, 2, 5].map((factor) => factor * magnitude).find((step) => step >= rough);
  const step = Math.max(1, nice ?? 10 * magnitude);
  return Array.from({ length: Math.ceil(top / step) + 1 }, (_, index) => index * step);
}
