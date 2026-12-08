import { DailyActivity } from './analytics-api';
import { DAILY_LIMIT, ticks, toMonths, toPoints } from './chart-data';

// Consecutive days from Thursday 1 January 2026, one task created, four to do, three started and two completed on each.
function days(count: number): DailyActivity[] {
  return Array.from({ length: count }, (_, i) => ({
    date: new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10),
    activities: 3,
    tasksCreated: 1,
    tasksTodo: 4,
    tasksStarted: 3,
    tasksCompleted: 2,
    commentsCreated: 0,
  }));
}

describe('chart data', () => {
  it('keeps one point per day on a short period', () => {
    const points = toPoints(days(DAILY_LIMIT));

    expect(points).toHaveLength(DAILY_LIMIT);
    expect(points[0]).toEqual({
      first: '2026-01-01',
      last: '2026-01-01',
      created: 1,
      todo: 4,
      started: 3,
      completed: 2,
    });
  });

  it('sums a long period by week, from Monday, without losing a day', () => {
    const points = toPoints(days(100));

    expect(points[0]).toEqual({
      first: '2026-01-01',
      last: '2026-01-04',
      created: 4,
      todo: 16,
      started: 12,
      completed: 8,
    });
    expect(points[1]).toEqual({
      first: '2026-01-05',
      last: '2026-01-11',
      created: 7,
      todo: 28,
      started: 21,
      completed: 14,
    });
    expect(points.at(-1)?.last).toBe('2026-04-10');
    expect(points.reduce((sum, p) => sum + p.created, 0)).toBe(100);
  });

  it('groups the days by month, newest first, with totals that include every day', () => {
    const quiet = { tasksCreated: 0, tasksTodo: 0, tasksStarted: 0, tasksCompleted: 0 };
    const onlyStarted = { tasksCreated: 0, tasksTodo: 0, tasksCompleted: 0 };
    const all = days(40).map((day) => {
      if (day.date === '2026-02-02') return { ...day, ...quiet };
      return day.date === '2026-02-03' ? { ...day, ...onlyStarted } : day;
    });
    const months = toMonths(all);

    expect(months.map((m) => [m.key, m.created, m.todo, m.started, m.completed])).toEqual([
      ['2026-02', 7, 28, 24, 14],
      ['2026-01', 31, 124, 93, 62],
    ]);
    expect(months[0].days.map((d) => d.date).slice(0, 2)).toEqual(['2026-02-09', '2026-02-08']);
    expect(months[0].days).toHaveLength(8);
  });

  it('draws whole round steps that reach the highest value', () => {
    expect(ticks(0)).toEqual([0, 1]);
    expect(ticks(1)).toEqual([0, 1]);
    expect(ticks(3)).toEqual([0, 1, 2, 3]);
    expect(ticks(7)).toEqual([0, 2, 4, 6, 8]);
    expect(ticks(10)).toEqual([0, 5, 10]);
    expect(ticks(137)).toEqual([0, 50, 100, 150]);
  });
});
