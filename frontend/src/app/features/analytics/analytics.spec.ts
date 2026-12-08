import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { MATERIAL_ANIMATIONS } from '@angular/material/core';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { TranslocoTestingModule } from '@jsverse/transloco';
import { Subject } from 'rxjs';
import { Me } from '../../core/api/models';
import { authInterceptor } from '../../core/auth/auth-interceptor';
import { provideLocalDates } from '../../core/i18n/date-adapter';
import { ActivityRecorded, MembershipRemoved, Realtime } from '../../core/realtime/realtime';
import { Analytics, REFRESH_MS } from './analytics';
import { ActivityReport } from './analytics-api';

const URL = '/api/organizations/o1/analytics/activity';

const ME: Me = {
  id: 'u1',
  email: 'a@test.dev',
  displayName: 'A',
  avatarUrl: 'default.png',
  systemRole: 'USER',
  preferredLanguage: 'it',
  createdAt: '2026-01-01T00:00:00.000Z',
  organizations: [
    { id: 'o1', name: 'My Org', createdAt: '2026-01-01T00:00:00.000Z', role: 'MEMBER' },
  ],
};

function report(activities: number): ActivityReport {
  const counts = {
    activities,
    tasksCreated: 2,
    tasksTodo: 4,
    tasksStarted: 3,
    tasksCompleted: 1,
    commentsCreated: 0,
  };
  return {
    from: '2026-11-09T00:00:00.000Z',
    to: '2026-12-09T00:00:00.000Z',
    timeZone: 'UTC',
    totals: counts,
    byDay: [{ date: '2026-12-08', ...counts }],
    byUser: [
      { userId: 'u1', displayName: 'Ada', ...counts },
      { userId: null, displayName: null, ...counts, tasksCreated: 4 },
    ],
    unassigned: { tasksTodo: 0, tasksStarted: 0, tasksCompleted: 0 },
  };
}

describe('Analytics', () => {
  let http: HttpTestingController;
  let harness: RouterTestingHarness;
  let el: HTMLElement;
  let realtime: {
    activity: Subject<ActivityRecorded>;
    connections: Subject<void>;
    removals: Subject<MembershipRemoved>;
  };

  async function open(url = '/organizations/o1/analytics'): Promise<void> {
    sessionStorage.setItem('accessToken', 'abc');
    realtime = { activity: new Subject(), connections: new Subject(), removals: new Subject() };
    await TestBed.configureTestingModule({
      imports: [
        TranslocoTestingModule.forRoot({
          langs: { it: {} },
          translocoConfig: { availableLangs: ['it'], defaultLang: 'it' },
        }),
      ],
      providers: [
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
        provideRouter([{ path: 'organizations/:orgId/analytics', component: Analytics }]),
        provideLocalDates(),
        // The calendar says it is closed at the end of an animation that does not run here.
        { provide: MATERIAL_ANIMATIONS, useValue: { animationsDisabled: true } },
        { provide: Realtime, useValue: realtime },
      ],
    }).compileComponents();
    http = TestBed.inject(HttpTestingController);
    harness = await RouterTestingHarness.create();
    await harness.navigateByUrl(url, Analytics);
    http.expectOne('/api/users/me').flush(ME);
    el = harness.fixture.nativeElement as HTMLElement;
  }

  afterEach(() => {
    vi.useRealTimers();
    http.verify();
    sessionStorage.clear();
  });

  const request = () => http.expectOne((r) => r.url === URL);
  const none = () => http.expectNone((r) => r.url === URL);
  const stable = () => harness.fixture.whenStable();
  const totals = () => [...el.querySelectorAll('.totals dd')].map((dd) => dd.textContent?.trim());

  async function answer(activities = 9): Promise<void> {
    request().flush(report(activities));
    await stable();
  }

  // Runs what is waiting for the end of the refresh window.
  function elapse(emit: () => void): void {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
    emit();
    vi.advanceTimersByTime(REFRESH_MS);
    vi.useRealTimers();
  }

  it('asks for the period of the link, from the first midnight to the one after the last day', async () => {
    await open('/organizations/o1/analytics?from=2026-11-09&to=2026-11-10');

    const sent = request();
    expect(sent.request.params.get('from')).toBe(new Date(2026, 10, 9).toISOString());
    expect(sent.request.params.get('to')).toBe(new Date(2026, 10, 11).toISOString());
    expect(sent.request.params.get('timeZone')).toBeTruthy();
    sent.flush(report(9));
  });

  it('shows the totals and the people, naming a deleted account as such', async () => {
    await open();
    await answer();

    expect(totals()).toEqual(['9', '2', '4', '3', '1', '0']);
    const people = [...el.querySelectorAll('.scroll tbody th')].map((th) => th.textContent?.trim());
    expect(people).toEqual(['Ada', 'analytics.people.deleted']);
    const bars = (series: string) =>
      [...el.querySelectorAll<HTMLElement>(`.bar.${series}`)].map((bar) => bar.style.width);
    expect(bars('created')).toEqual(['50%', '100%']);
    expect(bars('todo')).toEqual(['100%', '100%']);
    expect(bars('started')).toEqual(['75%', '75%']);
    expect(bars('completed')).toEqual(['25%', '25%']);
  });

  it('adds a row for the unassigned tasks, without the columns that belong to an author', async () => {
    await open();
    await stable();
    request().flush({
      ...report(9),
      unassigned: { tasksTodo: 8, tasksStarted: 0, tasksCompleted: 2 },
    });
    await stable();

    const rows = [...el.querySelectorAll('.scroll tbody tr')];
    const cells = [...rows[2]!.children].map((cell) => cell.textContent?.trim());
    expect(rows).toHaveLength(3);
    expect(cells).toEqual(['analytics.people.unassigned', '–', '8', '0', '2', '–', '–']);
    expect(rows[2]!.querySelector<HTMLElement>('.bar.todo')!.style.width).toBe('100%');
    expect(rows[0]!.querySelector<HTMLElement>('.bar.todo')!.style.width).toBe('50%');
  });

  it('says that there is nothing instead of drawing an empty chart', async () => {
    await open();
    await answer(0);

    expect(el.textContent).toContain('analytics.empty');
    expect(el.querySelector('app-activity-chart')).toBeNull();
  });

  it('does not ask anything for a link that makes no sense', async () => {
    await open('/organizations/o1/analytics?days=12');
    await stable();

    none();
    expect(el.textContent).toContain('analytics.period.invalid');
  });

  it('moves the link and reads again when another preset is chosen', async () => {
    await open();
    await answer();

    el.querySelector<HTMLButtonElement>('mat-button-toggle button')!.click();
    await stable();

    expect(TestBed.inject(Router).url).toBe('/organizations/o1/analytics?days=7');
    await answer(3);
    expect(totals()[0]).toBe('3');
  });

  const field = (index: number) =>
    el.querySelectorAll<HTMLInputElement>('mat-date-range-input input')[index];
  const calendarDays = () => [
    ...document.querySelectorAll<HTMLButtonElement>('.mat-calendar-body-cell'),
  ];
  const url = () => TestBed.inject(Router).url;

  async function openCalendar(): Promise<void> {
    el.querySelector<HTMLButtonElement>('mat-datepicker-toggle button')!.click();
    await stable();
  }

  async function click(day: number): Promise<void> {
    calendarDays()[day].click();
    await stable();
  }

  async function type(index: number, value: string): Promise<void> {
    field(index).value = value;
    field(index).dispatchEvent(new Event('input'));
    field(index).dispatchEvent(new Event('change'));
    await stable();
  }

  it('takes a range from the calendar only once both ends are chosen', async () => {
    await open('/organizations/o1/analytics?from=2026-11-09&to=2026-11-30');
    await answer();

    await openCalendar();
    await click(2);
    expect(url()).toContain('from=2026-11-09&to=2026-11-30');
    none();

    await click(6);
    expect(url()).toContain('from=2026-11-03&to=2026-11-07');
    await answer();
  });

  it('keeps the period when the calendar is closed halfway or without a choice', async () => {
    await open();
    await answer();
    const shown = field(0).value;
    const close = async () => {
      document.querySelector<HTMLElement>('.cdk-overlay-backdrop')!.click();
      // The datepicker reports that it closed from a timer, which whenStable does not wait for.
      await new Promise((resolve) => setTimeout(resolve));
      await stable();
    };

    await openCalendar();
    await close();
    await openCalendar();
    await click(2);
    await close();

    expect(url()).toBe('/organizations/o1/analytics');
    expect(field(0).value).toBe(shown);
    expect(field(1).value).not.toBe('');
  });

  it('takes a date written by hand, and refuses one that does not fit', async () => {
    await open('/organizations/o1/analytics?from=2026-11-09&to=2026-11-30');
    await answer();

    await type(0, '1/10/2026');
    expect(url()).toContain('from=2026-10-01&to=2026-11-30');
    await answer();

    await type(1, '1/09/2026');
    expect(el.textContent).toContain('analytics.period.invalid');
    none();
  });

  it('refuses a day after today, as the calendar does', async () => {
    await open();
    await answer();
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);

    await type(1, `${tomorrow.getDate()}/${tomorrow.getMonth() + 1}/${tomorrow.getFullYear()}`);

    expect(el.textContent).toContain('analytics.period.invalid');
    expect(url()).toBe('/organizations/o1/analytics');
    none();
  });

  it('reads once more when the log of this organization grows, however many changes arrive', async () => {
    await open();
    await answer();

    elapse(() => realtime.activity.next({ orgId: 'other' }));
    none();
    elapse(() => {
      realtime.activity.next({ orgId: 'o1' });
      realtime.activity.next({ orgId: 'o1' });
    });

    expect(el.querySelector('mat-progress-bar')).toBeNull();
    await answer(10);
    expect(totals()[0]).toBe('10');
  });

  it('reads again after a reconnection', async () => {
    await open();
    await answer();

    elapse(() => realtime.connections.next());

    await answer(11);
    expect(totals()[0]).toBe('11');
  });

  it('keeps the numbers when a refresh fails for a moment', async () => {
    await open();
    await answer();

    elapse(() => realtime.activity.next({ orgId: 'o1' }));
    request().flush(null, { status: 502, statusText: 'Bad Gateway' });
    await stable();

    expect(totals()[0]).toBe('9');
    expect(el.textContent).toContain('errors.UNKNOWN');
  });

  it('takes the numbers away once the member is removed', async () => {
    await open();
    await answer();

    elapse(() => realtime.removals.next({ orgId: 'o1', userId: 'someone else' }));
    none();
    elapse(() => realtime.removals.next({ orgId: 'o1', userId: 'u1' }));
    request().flush({ code: 'ORGANIZATION_NOT_FOUND' }, { status: 404, statusText: 'Not Found' });
    await stable();

    expect(el.querySelector('.totals')).toBeNull();
    expect(el.textContent).toContain('errors.ORGANIZATION_NOT_FOUND');
  });

  it('offers to try again when the first read fails', async () => {
    await open();
    request().flush({ code: 'INSUFFICIENT_ROLE' }, { status: 403, statusText: 'Forbidden' });
    await stable();

    expect(el.textContent).toContain('errors.INSUFFICIENT_ROLE');
    el.querySelector<HTMLButtonElement>('.form-error button')!.click();
    await answer();
    expect(totals()[0]).toBe('9');
  });
});
