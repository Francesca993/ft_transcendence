import { ComponentFixture, TestBed } from '@angular/core/testing';
import { TranslocoTestingModule } from '@jsverse/transloco';
import { Point } from '../chart-data';
import { ActivityChart } from './activity-chart';

const point = (
  first: string,
  created: number,
  completed: number,
  started = 0,
  todo = 0,
): Point => ({
  first,
  last: first,
  created,
  todo,
  started,
  completed,
});

describe('ActivityChart', () => {
  let fixture: ComponentFixture<ActivityChart>;
  let el: HTMLElement;

  async function draw(points: Point[]): Promise<void> {
    await TestBed.configureTestingModule({
      imports: [
        TranslocoTestingModule.forRoot({
          langs: { en: {} },
          translocoConfig: { availableLangs: ['en'], defaultLang: 'en' },
        }),
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(ActivityChart);
    fixture.componentRef.setInput('points', points);
    fixture.componentRef.setInput('lang', 'en');
    await fixture.whenStable();
    el = fixture.nativeElement as HTMLElement;
  }

  async function press(key: string): Promise<void> {
    el.querySelector('.plot')!.dispatchEvent(new KeyboardEvent('keydown', { key }));
    await fixture.whenStable();
  }

  const tooltip = () => el.querySelector('.tooltip')?.textContent?.replace(/\s+/g, ' ').trim();

  const drawn = () =>
    [...el.querySelectorAll('path.line')].map((line) =>
      line.getAttribute('class')!.replace('line ', ''),
    );
  const highestTick = () =>
    [...el.querySelectorAll('.tick:not(.x-tick)')].at(-1)!.textContent!.trim();

  async function toggle(series: 'created' | 'todo' | 'started' | 'completed'): Promise<void> {
    const index = ['created', 'todo', 'started', 'completed'].indexOf(series);
    el.querySelectorAll<HTMLButtonElement>('mat-chip-option button')[index].click();
    await fixture.whenStable();
  }

  it('draws the four series, and only the chosen ones on a scale of their own', async () => {
    await draw([point('2026-12-01', 40, 1, 2), point('2026-12-02', 0, 2, 3)]);
    expect(drawn()).toEqual(['created', 'todo', 'started', 'completed']);
    expect(highestTick()).toBe('40');

    await toggle('created');
    expect(drawn()).toEqual(['todo', 'started', 'completed']);
    expect(highestTick()).toBe('3');
    await press('Home');
    expect(tooltip()).toContain('2 analytics.chart.started 1 analytics.chart.completed');
    expect(tooltip()).not.toContain('analytics.chart.created');

    await toggle('todo');
    await toggle('started');
    await toggle('completed');
    expect(drawn()).toEqual([]);

    await toggle('completed');
    await toggle('created');
    expect(drawn()).toEqual(['created', 'completed']);
  });

  it('reads the values with the keys and stops at the ends', async () => {
    await draw([point('2026-12-01', 3, 1), point('2026-12-02', 0, 2)]);

    expect(tooltip()).toBeUndefined();
    await press('ArrowLeft');
    expect(tooltip()).toContain('Dec 1');
    expect(tooltip()).toContain(
      '3 analytics.chart.created 0 analytics.chart.todo 0 analytics.chart.started 1 analytics.chart.completed',
    );
    await press('ArrowLeft');
    expect(tooltip()).toContain('Dec 1');
    await press('End');
    expect(tooltip()).toContain('Dec 2');
    await press('Escape');
    expect(tooltip()).toBeUndefined();
  });

  it('places a single day, and keeps the selection when the data is read again', async () => {
    await draw([point('2026-12-01', 0, 0)]);

    expect(el.querySelector('path.line')!.getAttribute('d')).not.toContain('NaN');
    await press('Home');
    fixture.componentRef.setInput('points', [point('2026-12-01', 5, 0)]);
    await fixture.whenStable();
    expect(tooltip()).toContain('5 analytics.chart.created');
  });

  it('names the lines at their end, leaving out those that would touch', async () => {
    const names = () =>
      [...el.querySelectorAll('.end-label')].map((label) => label.textContent!.trim());
    await draw([point('2026-12-01', 0, 0), point('2026-12-02', 12, 0, 8, 4)]);
    expect(names()).toEqual([
      'analytics.chart.created',
      'analytics.chart.todo',
      'analytics.chart.started',
      'analytics.chart.completed',
    ]);

    fixture.componentRef.setInput('points', [point('2026-12-02', 8, 0, 0)]);
    await fixture.whenStable();
    expect(names()).toEqual(['analytics.chart.created']);
  });
});
