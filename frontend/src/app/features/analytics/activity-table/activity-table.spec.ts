import { ComponentFixture, TestBed } from '@angular/core/testing';
import { TranslocoTestingModule } from '@jsverse/transloco';
import { DailyActivity } from '../analytics-api';
import { ActivityTable } from './activity-table';

const day = (
  date: string,
  tasksCreated: number,
  tasksCompleted: number,
  tasksStarted = 0,
  tasksTodo = 0,
): DailyActivity => ({
  date,
  activities: tasksCreated + tasksCompleted,
  tasksCreated,
  tasksTodo,
  tasksStarted,
  tasksCompleted,
  commentsCreated: 0,
});

const DAYS = [
  day('2026-10-05', 0, 0),
  day('2026-11-29', 2, 0),
  day('2026-11-30', 1, 1),
  day('2026-12-01', 3, 1, 2, 4),
  day('2026-12-02', 0, 0),
];

describe('ActivityTable', () => {
  let fixture: ComponentFixture<ActivityTable>;
  let el: HTMLElement;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [
        TranslocoTestingModule.forRoot({
          langs: { en: {} },
          translocoConfig: { availableLangs: ['en'], defaultLang: 'en' },
        }),
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(ActivityTable);
    fixture.componentRef.setInput('days', DAYS);
    fixture.componentRef.setInput('lang', 'en');
    await fixture.whenStable();
    el = fixture.nativeElement as HTMLElement;
  });

  const rows = () =>
    [...el.querySelectorAll('tbody tr')].map((row) =>
      [...row.children].map((cell) =>
        cell.textContent?.replace(/expand_more|chevron_right/, '').trim(),
      ),
    );

  async function toggle(index: number): Promise<void> {
    el.querySelectorAll('button')[index].click();
    await fixture.whenStable();
  }

  it('shows the months newest first, with only the latest one open', () => {
    expect(rows()).toEqual([
      ['December 2026', '3', '4', '2', '1'],
      ['Tue, Dec 1', '3', '4', '2', '1'],
      ['November 2026', '3', '0', '0', '1'],
      ['October 2026', '0', '0', '0', '0'],
    ]);
  });

  it('opens and closes a month, and has nothing to open in an empty one', async () => {
    expect(el.querySelectorAll('button')).toHaveLength(2);

    await toggle(1);
    await toggle(0);

    expect(rows()).toEqual([
      ['December 2026', '3', '4', '2', '1'],
      ['November 2026', '3', '0', '0', '1'],
      ['Mon, Nov 30', '1', '0', '0', '1'],
      ['Sun, Nov 29', '2', '0', '0', '0'],
      ['October 2026', '0', '0', '0', '0'],
    ]);
  });

  it('keeps what is open when the data is read again', async () => {
    await toggle(1);

    fixture.componentRef.setInput('days', [...DAYS, day('2026-12-03', 1, 0)]);
    await fixture.whenStable();

    expect(el.querySelectorAll('button[aria-expanded="true"]')).toHaveLength(2);
    expect(rows()[1]).toEqual(['Thu, Dec 3', '1', '0', '0', '0']);
  });
});
