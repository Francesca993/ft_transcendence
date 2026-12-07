import { inject, Injectable } from '@angular/core';
import {
  DateAdapter,
  MAT_DATE_FORMATS,
  MAT_NATIVE_DATE_FORMATS,
  NativeDateAdapter,
} from '@angular/material/core';
import { TranslocoService } from '@jsverse/transloco';

const NUMERIC_DATE = /^\s*(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})\s*$/;

@Injectable()
export class LocalDateAdapter extends NativeDateAdapter {
  constructor() {
    super();
    inject(TranslocoService).langChanges$.subscribe((lang) => this.setLocale(lang));
  }

  override parse(value: unknown, parseFormat?: unknown): Date | null {
    const match = typeof value === 'string' ? NUMERIC_DATE.exec(value) : null;
    if (!match) {
      return super.parse(value, parseFormat);
    }
    const [first, second, year] = match.slice(1).map(Number);
    const [day, month] = String(this.locale).startsWith('en') ? [second, first] : [first, second];
    const date = new Date(year, month - 1, day);
    if (date.getMonth() !== month - 1 || date.getDate() !== day) {
      return this.invalid();
    }
    return date;
  }
}

export function provideLocalDates() {
  return [
    { provide: DateAdapter, useClass: LocalDateAdapter },
    { provide: MAT_DATE_FORMATS, useValue: MAT_NATIVE_DATE_FORMATS },
  ];
}
