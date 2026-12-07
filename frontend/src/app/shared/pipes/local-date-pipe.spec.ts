import { LocalDatePipe } from './local-date-pipe';

describe('LocalDatePipe', () => {
  const pipe = new LocalDatePipe();

  it('shows a due date as the same day in every time zone', () => {
    expect(pipe.transform('2026-12-05T00:00:00.000Z', 'en', 'day')).toBe('Dec 5, 2026');
  });

  it('follows the language', () => {
    expect(pipe.transform('2026-12-05T00:00:00.000Z', 'it', 'day')).toBe('5 dic 2026');
  });

  it('shows nothing for a missing or broken date', () => {
    expect(pipe.transform(null, 'it')).toBe('');
    expect(pipe.transform('not a date', 'it')).toBe('');
  });
});
