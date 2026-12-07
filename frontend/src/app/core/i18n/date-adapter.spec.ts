import { TestBed } from '@angular/core/testing';
import { DateAdapter } from '@angular/material/core';
import { TranslocoService, TranslocoTestingModule } from '@jsverse/transloco';
import { provideLocalDates } from './date-adapter';

describe('LocalDateAdapter', () => {
  let adapter: DateAdapter<Date>;
  let transloco: TranslocoService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [
        TranslocoTestingModule.forRoot({
          langs: { it: {}, en: {} },
          translocoConfig: { availableLangs: ['it', 'en'], defaultLang: 'it' },
        }),
      ],
      providers: [provideLocalDates()],
    });
    adapter = TestBed.inject(DateAdapter);
    transloco = TestBed.inject(TranslocoService);
  });

  function parsed(text: string): number[] | null {
    const date = adapter.parse(text, null);
    return date && adapter.isValid(date)
      ? [date.getFullYear(), date.getMonth() + 1, date.getDate()]
      : null;
  }

  it('reads day/month/year in Italian', () => {
    expect(parsed('05/12/2026')).toEqual([2026, 12, 5]);
    expect(parsed('5.12.2026')).toEqual([2026, 12, 5]);
  });

  it('reads month/day/year in English', () => {
    transloco.setActiveLang('en');
    expect(parsed('12/05/2026')).toEqual([2026, 12, 5]);
  });

  it('refuses a day that does not exist', () => {
    expect(parsed('31/02/2026')).toBeNull();
  });
});
