import {
  afterNextRender,
  Component,
  computed,
  DestroyRef,
  ElementRef,
  inject,
  input,
  linkedSignal,
  signal,
} from '@angular/core';
import { MatChipsModule } from '@angular/material/chips';
import { TranslocoPipe } from '@jsverse/transloco';
import { Point, Series, SERIES, ticks, utcDay } from '../chart-data';

const HEIGHT = 240;
const TOP = 12;
const BOTTOM = HEIGHT - 28;
const LEFT = 36;
const LABELLED_FROM = 520;
const LABEL_GAP = 14;
const TICK_SPACE = 70;
const MARKERS_UP_TO = 31;

@Component({
  selector: 'app-activity-chart',
  imports: [MatChipsModule, TranslocoPipe],
  templateUrl: './activity-chart.html',
  styleUrl: './activity-chart.scss',
})
export class ActivityChart {
  readonly points = input.required<Point[]>();
  readonly lang = input.required<string>();

  protected readonly series = SERIES;
  protected readonly hidden = signal<ReadonlySet<Series>>(new Set());
  protected readonly shown = computed(() => SERIES.filter((key) => !this.hidden().has(key)));
  protected readonly height = HEIGHT;
  protected readonly bottom = BOTTOM;
  protected readonly top = TOP;
  protected readonly width = signal(640);

  protected readonly active = linkedSignal<Point[], number | null>({
    source: this.points,
    computation: (points, previous) => {
      const index = previous?.value ?? null;
      return index !== null && index < points.length ? index : null;
    },
  });

  protected readonly number = computed(() => new Intl.NumberFormat(this.lang()));

  private readonly dates = computed(() => {
    const lang = this.lang();
    const day = { day: 'numeric', month: 'short', timeZone: 'UTC' } as const;
    return {
      axis: new Intl.DateTimeFormat(lang, day),
      day: new Intl.DateTimeFormat(lang, { ...day, weekday: 'short', year: 'numeric' }),
      week: new Intl.DateTimeFormat(lang, { ...day, year: 'numeric' }),
    };
  });

  protected readonly layout = computed(() => {
    const points = this.points();
    const shown = this.shown();
    const labelled = this.width() >= LABELLED_FROM;
    const end = this.width() - (labelled ? 96 : 28);
    const plotWidth = Math.max(end - LEFT, 1);
    const values = ticks(Math.max(0, ...points.flatMap((p) => shown.map((key) => p[key]))));
    const max = values[values.length - 1];
    const step = points.length > 1 ? plotWidth / (points.length - 1) : 0;
    const x = points.map((_, i) => (step ? LEFT + i * step : LEFT + plotWidth / 2));
    const y = (value: number) => BOTTOM - (value / max) * (BOTTOM - TOP);
    const every = Math.ceil(points.length / Math.max(1, Math.floor(plotWidth / TICK_SPACE)));
    const lines = shown.map((key) => {
      const marks = points.map((p, i) => ({ x: x[i], y: y(p[key]) }));
      return {
        key,
        marks,
        path: marks.map((mark, i) => `${i ? 'L' : 'M'}${mark.x} ${mark.y}`).join(''),
        dots: points.length <= MARKERS_UP_TO ? marks : marks.slice(-1),
      };
    });
    return {
      left: LEFT,
      end,
      step,
      x,
      lines,
      labels: labelled
        ? endLabels(lines.map(({ key, marks }) => ({ key, y: marks.at(-1)?.y ?? BOTTOM })))
        : [],
      yTicks: values.map((value) => ({ value, y: y(value) })),
      xTicks: points.map((p, i) => ({ date: p.first, x: x[i] })).filter((_, i) => i % every === 0),
    };
  });

  protected readonly selected = computed(() => {
    const index = this.active();
    return index === null ? null : { point: this.points()[index], x: this.layout().x[index] };
  });

  constructor() {
    const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    const destroyRef = inject(DestroyRef);
    afterNextRender(() => {
      if (typeof ResizeObserver === 'undefined') return;
      const observer = new ResizeObserver(([entry]) => {
        if (entry.contentRect.width > 0) this.width.set(entry.contentRect.width);
      });
      observer.observe(host);
      destroyRef.onDestroy(() => observer.disconnect());
    });
  }

  protected toggle(key: Series): void {
    const hidden = new Set(this.hidden());
    if (!hidden.delete(key)) hidden.add(key);
    this.hidden.set(hidden);
  }

  protected axisDate(date: string): string {
    return this.dates().axis.format(utcDay(date));
  }

  protected title({ first, last }: Point): string {
    return first === last
      ? this.dates().day.format(utcDay(first))
      : this.dates().week.formatRange(utcDay(first), utcDay(last));
  }

  protected point(event: PointerEvent): void {
    const { left, step } = this.layout();
    const offset = event.clientX - (event.currentTarget as Element).getBoundingClientRect().left;
    this.select(step ? Math.round((offset - left) / step) : 0);
  }

  protected leave(event: PointerEvent): void {
    if (event.pointerType === 'mouse') this.active.set(null);
  }

  protected focus(): void {
    this.select(this.active() ?? this.points().length - 1);
  }

  protected press(event: KeyboardEvent): void {
    const last = this.points().length - 1;
    const current = this.active() ?? last;
    const targets: Record<string, number> = {
      ArrowLeft: current - 1,
      ArrowRight: current + 1,
      Home: 0,
      End: last,
    };
    if (event.key === 'Escape') this.active.set(null);
    if (!(event.key in targets)) return;
    event.preventDefault();
    this.select(targets[event.key]);
  }

  private select(index: number): void {
    this.active.set(Math.min(Math.max(index, 0), this.points().length - 1));
  }
}

function endLabels(ends: { key: Series; y: number }[]) {
  return ends.filter((label) =>
    ends.every((other) => other === label || Math.abs(other.y - label.y) >= LABEL_GAP),
  );
}
