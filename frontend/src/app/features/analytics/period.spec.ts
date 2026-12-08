import { convertToParamMap } from '@angular/router';
import { formatDay, parseDay } from '../../core/api/calendar-day';
import { presetParams, rangeParams, readPeriod, toActivityQuery } from './period';

// days are built with local date parts, so these hold in any time zone
const today = new Date(2026, 11, 8, 15, 30);

function read(params: Record<string, string>) {
  const period = readPeriod(convertToParamMap(params), today);
  return period && [period.preset, formatDay(period.first), formatDay(period.last)];
}

describe('period', () => {
  it('ends a preset today and counts today in it', () => {
    expect(read({})).toEqual([30, '2026-11-09', '2026-12-08']);
    expect(read({ days: '7' })).toEqual([7, '2026-12-02', '2026-12-08']);
    expect(read({ days: '365' })).toEqual([365, '2025-12-09', '2026-12-08']);
  });

  it('reads a range of days, up to a year', () => {
    expect(read({ from: '2026-11-01', to: '2026-11-01' })).toEqual([
      null,
      '2026-11-01',
      '2026-11-01',
    ]);
    expect(read({ from: '2025-12-09', to: '2026-12-08' })).toEqual([
      null,
      '2025-12-09',
      '2026-12-08',
    ]);
  });

  it('refuses a link that makes no sense', () => {
    for (const params of <Record<string, string>[]>[
      { days: '12' },
      { from: '2026-11-01' },
      { from: '2026-11-02', to: '2026-11-01' },
      { from: '2025-12-08', to: '2026-12-08' },
      { from: '2026-02-30', to: '2026-03-02' },
      { from: '2026-12-01', to: '2026-12-09' },
      { from: 'yesterday', to: '2026-03-02' },
    ]) {
      expect(read(params), JSON.stringify(params)).toBeNull();
    }
  });

  it('asks the server from the first midnight to the one after the last day', () => {
    const query = toActivityQuery({
      preset: null,
      first: new Date(2026, 10, 9),
      last: new Date(2026, 10, 30),
    });

    expect(query.from).toBe(new Date(2026, 10, 9).toISOString());
    expect(query.to).toBe(new Date(2026, 11, 1).toISOString());
    expect(query.timeZone).toBe(Intl.DateTimeFormat().resolvedOptions().timeZone);
  });

  it('writes the link that it reads', () => {
    expect(presetParams(30)).toEqual({});
    expect(presetParams(90)).toEqual({ days: '90' });
    expect(rangeParams(new Date(2026, 0, 5), new Date(2026, 1, 1))).toEqual({
      from: '2026-01-05',
      to: '2026-02-01',
    });
    expect(parseDay('2026-1-5')).toBeNull();
  });
});
