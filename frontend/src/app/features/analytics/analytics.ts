import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { ActivatedRoute, ParamMap, Router, RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatCardModule } from '@angular/material/card';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { provideDatepickerLabels } from '../../core/i18n/datepicker-intl';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { TranslocoPipe } from '@jsverse/transloco';
import {
  auditTime,
  catchError,
  combineLatest,
  EMPTY,
  filter,
  merge,
  Observable,
  startWith,
  Subject,
  switchMap,
  tap,
} from 'rxjs';
import { apiErrorKey } from '../../core/api/api-error';
import { formatDay } from '../../core/api/calendar-day';
import { Session } from '../../core/auth/session';
import { activeLang } from '../../core/i18n/language';
import { Realtime } from '../../core/realtime/realtime';
import { ActivityChart } from './activity-chart/activity-chart';
import { ActivityTable } from './activity-table/activity-table';
import { ActivityCounts, ActivityReport, AnalyticsApi } from './analytics-api';
import { toPoints } from './chart-data';
import {
  isValidRange,
  lastDays,
  MAX_DAYS,
  Period,
  Preset,
  presetParams,
  PRESETS,
  rangeParams,
  readPeriod,
  toActivityQuery,
} from './period';

const MEASURES = [
  { series: 'created', field: 'tasksCreated' },
  { series: 'todo', field: 'tasksTodo' },
  { series: 'started', field: 'tasksStarted' },
  { series: 'completed', field: 'tasksCompleted' },
] as const;

export const REFRESH_MS = 1000;

interface PersonRow {
  id: string;
  name: string | null;
  fallback: string;
  counts: Partial<ActivityCounts>;
}

@Component({
  providers: [provideDatepickerLabels()],
  selector: 'app-analytics',
  imports: [
    ReactiveFormsModule,
    RouterLink,
    MatButtonModule,
    MatButtonToggleModule,
    MatCardModule,
    MatDatepickerModule,
    MatFormFieldModule,
    MatIconModule,
    MatProgressBarModule,
    TranslocoPipe,
    ActivityChart,
    ActivityTable,
  ],
  templateUrl: './analytics.html',
  styleUrl: './analytics.scss',
})
export class Analytics {
  private readonly api = inject(AnalyticsApi);
  private readonly session = inject(Session);
  private readonly realtime = inject(Realtime);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly retry$ = new Subject<void>();

  protected readonly lang = activeLang();
  protected readonly presets = PRESETS;
  protected readonly maxDays = MAX_DAYS;
  protected readonly measures = MEASURES;
  protected readonly totals = [
    'activities',
    'tasksCreated',
    'tasksTodo',
    'tasksStarted',
    'tasksCompleted',
    'commentsCreated',
  ] as const;
  protected readonly range = new FormGroup({
    first: new FormControl<Date | null>(null),
    last: new FormControl<Date | null>(null),
  });

  protected readonly orgId = signal('');
  protected readonly orgName = computed(
    () => this.session.user()?.organizations.find((org) => org.id === this.orgId())?.name,
  );
  protected readonly today = signal(new Date());
  protected readonly period = signal<Period | null>(null);
  protected readonly rangeError = signal(false);
  protected readonly report = signal<ActivityReport | null>(null);
  protected readonly loading = signal(false);
  protected readonly errorKey = signal<string | null>(null);

  protected readonly number = computed(() => new Intl.NumberFormat(this.lang()));
  protected readonly points = computed(() => toPoints(this.report()?.byDay ?? []));
  protected readonly people = computed(() => personRows(this.report()));
  protected readonly peak = computed(() =>
    Math.max(1, ...this.people().flatMap((row) => MEASURES.map((m) => row.counts[m.field] ?? 0))),
  );

  constructor() {
    this.session.loadUser().subscribe({ error: () => {} });
    combineLatest([this.route.paramMap, this.route.queryParamMap])
      .pipe(
        switchMap(([path, query]) => this.watch(path.get('orgId') ?? '', query)),
        takeUntilDestroyed(),
      )
      .subscribe((report) => {
        this.report.set(report);
        this.errorKey.set(null);
      });
  }

  protected format(count: number | undefined): string {
    return count === undefined ? '–' : this.number().format(count);
  }

  protected choosePreset(preset: Preset): void {
    this.navigate(presetParams(preset));
  }

  protected applyRange(): void {
    const { first, last } = this.range.getRawValue();
    const shown = this.period();
    if (!first || !last) return this.show(shown);
    if (shown && sameDay(first, shown.first) && sameDay(last, shown.last)) {
      this.rangeError.set(false);
      return;
    }
    const valid = isValidRange(first, last, this.today());
    this.rangeError.set(!valid);
    if (valid) this.navigate(rangeParams(first, last));
  }

  protected retry(): void {
    this.errorKey.set(null);
    this.retry$.next();
  }

  private navigate(queryParams: Record<string, string>): void {
    void this.router.navigate([], { relativeTo: this.route, queryParams, replaceUrl: true });
  }

  private watch(orgId: string, query: ParamMap): Observable<ActivityReport> {
    if (orgId !== this.orgId()) this.report.set(null);
    this.orgId.set(orgId);
    const period = readPeriod(query);
    this.show(period);
    this.errorKey.set(null);
    this.loading.set(false);
    if (!period) {
      this.report.set(null);
      return EMPTY;
    }
    let shown = false;
    return merge(this.retry$, this.changes(orgId)).pipe(
      startWith(undefined),
      switchMap(() => {
        this.loading.set(!shown);
        const current = period.preset ? lastDays(period.preset) : period;
        return this.api.activity(orgId, toActivityQuery(current)).pipe(
          tap(() => {
            shown = true;
            this.loading.set(false);
          }),
          catchError((error: unknown) => {
            if (!shown || isRefusal(error)) {
              shown = false;
              this.report.set(null);
            }
            this.loading.set(false);
            this.errorKey.set(apiErrorKey(error));
            return EMPTY;
          }),
        );
      }),
    );
  }

  private changes(orgId: string): Observable<unknown> {
    return merge(
      this.realtime.activity.pipe(filter((event) => event.orgId === orgId)),
      this.realtime.connections,
      this.realtime.removals.pipe(
        filter((event) => event.orgId === orgId && event.userId === this.session.user()?.id),
      ),
    ).pipe(auditTime(REFRESH_MS));
  }

  private show(period: Period | null): void {
    this.period.set(period);
    this.today.set(new Date());
    this.rangeError.set(period === null);
    if (period) {
      this.range.setValue({ first: period.first, last: period.last }, { emitEvent: false });
    }
  }
}

function personRows(report: ActivityReport | null): PersonRow[] {
  if (!report) return [];
  const rows: PersonRow[] = report.byUser.map((person) => ({
    id: person.userId ?? 'deleted',
    name: person.displayName,
    fallback: 'analytics.people.deleted',
    counts: person,
  }));
  if (Object.values(report.unassigned).some((count) => count > 0)) {
    rows.push({
      id: 'unassigned',
      name: null,
      fallback: 'analytics.people.unassigned',
      counts: report.unassigned,
    });
  }
  return rows;
}

function sameDay(a: Date, b: Date): boolean {
  return formatDay(a) === formatDay(b);
}

function isRefusal(error: unknown): boolean {
  return error instanceof HttpErrorResponse && (error.status === 403 || error.status === 404);
}
