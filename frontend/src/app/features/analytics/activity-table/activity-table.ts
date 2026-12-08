import { Component, computed, input, linkedSignal } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { TranslocoPipe } from '@jsverse/transloco';
import { DailyActivity } from '../analytics-api';
import { SERIES, toMonths, utcDay } from '../chart-data';

@Component({
  selector: 'app-activity-table',
  imports: [MatIconModule, TranslocoPipe],
  templateUrl: './activity-table.html',
  styleUrl: './activity-table.scss',
})
export class ActivityTable {
  readonly days = input.required<DailyActivity[]>();
  readonly lang = input.required<string>();

  protected readonly series = SERIES;
  protected readonly months = computed(() => toMonths(this.days()));
  private readonly latest = computed(() => this.months()[0]?.key);

  protected readonly open = linkedSignal<string | undefined, ReadonlySet<string>>({
    source: this.latest,
    computation: (latest) => new Set(latest ? [latest] : []),
  });

  protected readonly number = computed(() => new Intl.NumberFormat(this.lang()));
  private readonly dates = computed(() => {
    const lang = this.lang();
    return {
      month: new Intl.DateTimeFormat(lang, { month: 'long', year: 'numeric', timeZone: 'UTC' }),
      day: new Intl.DateTimeFormat(lang, {
        weekday: 'short',
        day: 'numeric',
        month: 'short',
        timeZone: 'UTC',
      }),
    };
  });

  protected monthName(key: string): string {
    return this.dates().month.format(utcDay(`${key}-01`));
  }

  protected dayName(date: string): string {
    return this.dates().day.format(utcDay(date));
  }

  protected toggle(key: string): void {
    const open = new Set(this.open());
    if (!open.delete(key)) open.add(key);
    this.open.set(open);
  }
}
