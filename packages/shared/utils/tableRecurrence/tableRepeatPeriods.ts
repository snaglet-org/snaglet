/**
 * Day primitives shared by the recurrence engine (`tableRecurrence.ts`) and
 * the repeat editor model (`tableRepeatSpec.ts`): weekday codes, the units,
 * and whole-day math (day numbers).
 *
 * Days are integers: days since 1970-01-01 on a UTC clock, so a day is
 * always a day and nothing passes through a time zone.
 */

import { DAY_MS } from '../dateTime';

export type TableRepeatUnit = 'day' | 'week' | 'month' | 'year';
export type TableRepeatWeekday = 'MO' | 'TU' | 'WE' | 'TH' | 'FR' | 'SA' | 'SU';

export const REPEAT_WEEKDAYS: readonly TableRepeatWeekday[] = [
  'MO',
  'TU',
  'WE',
  'TH',
  'FR',
  'SA',
  'SU',
];

// days

/** A `YYYY-MM-DD` date as a day number, or null when malformed or not a real date. */
export function dayOf(date: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(date);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const clock = new Date(0);
  clock.setUTCFullYear(y, mo - 1, d);
  if (clock.getUTCFullYear() !== y || clock.getUTCMonth() !== mo - 1 || clock.getUTCDate() !== d)
    return null;
  return Math.round(clock.getTime() / DAY_MS);
}

export function weekdayOfDay(day: number): TableRepeatWeekday {
  // 1970-01-01 was a Thursday.
  return REPEAT_WEEKDAYS[(((day + 3) % 7) + 7) % 7]!;
}
