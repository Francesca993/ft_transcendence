import { dueDateFromApi, dueDateToApi, isOverdue } from './due-date';

describe('due date', () => {
  it('sends the picked day as midnight UTC', () => {
    expect(dueDateToApi(new Date(2026, 11, 5))).toBe('2026-12-05T00:00:00.000Z');
    expect(dueDateToApi(null)).toBeNull();
  });

  it('shows the stored day in the datepicker', () => {
    const day = dueDateFromApi('2026-12-05T00:00:00.000Z')!;
    expect([day.getFullYear(), day.getMonth(), day.getDate()]).toEqual([2026, 11, 5]);
    expect(dueDateFromApi(null)).toBeNull();
  });

  it('is overdue only from the day after', () => {
    const now = new Date(2026, 11, 5, 18, 30);
    expect(isOverdue('2026-12-04T00:00:00.000Z', now)).toBe(true);
    expect(isOverdue('2026-12-05T00:00:00.000Z', now)).toBe(false);
    expect(isOverdue(null, now)).toBe(false);
  });
});
