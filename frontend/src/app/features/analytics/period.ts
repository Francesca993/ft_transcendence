import { ParamMap } from '@angular/router';
import { formatDay, parseDay } from '../../core/api/calendar-day';
import { ActivityQuery } from './analytics-api';

export const PRESETS = [7, 30, 90, 365] as const;
export type Preset = (typeof PRESETS)[number];
export const DEFAULT_PRESET: Preset = 30;

export const MAX_DAYS = 365;

// Calendar days
export interface Period {
  preset: Preset | null;
  first: Date;
  last: Date;
}

export function lastDays(preset: Preset, today = new Date()): Period {
  const [year, month, day] = [today.getFullYear(), today.getMonth(), today.getDate()];
  return {
    preset,
    first: new Date(year, month, day - preset + 1),
    last: new Date(year, month, day),
  };
}

export function isValidRange(first: Date, last: Date, today = new Date()): boolean {
  const days = Math.round((last.getTime() - first.getTime()) / 86_400_000) + 1;
  return days >= 1 && days <= MAX_DAYS && last <= today;
}

export function readPeriod(params: ParamMap, today = new Date()): Period | null {
  const from = params.get('from');
  const to = params.get('to');
  if (from === null && to === null) {
    const days = params.get('days') ?? String(DEFAULT_PRESET);
    const preset = PRESETS.find((value) => String(value) === days);
    return preset ? lastDays(preset, today) : null;
  }
  const first = parseDay(from ?? '');
  const last = parseDay(to ?? '');
  return first && last && isValidRange(first, last, today) ? { preset: null, first, last } : null;
}

export function presetParams(preset: Preset): Record<string, string> {
  return preset === DEFAULT_PRESET ? {} : { days: String(preset) };
}

export function rangeParams(first: Date, last: Date): Record<string, string> {
  return { from: formatDay(first), to: formatDay(last) };
}

export function toActivityQuery({ first, last }: Period): ActivityQuery {
  const end = new Date(last.getFullYear(), last.getMonth(), last.getDate() + 1);
  return {
    from: first.toISOString(),
    to: end.toISOString(),
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  };
}
