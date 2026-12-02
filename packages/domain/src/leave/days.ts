import type { Half, IsoDate } from '@repo/types';

import { fmt } from '../format';
import { eachDay, type HolidayLookup, isOff, isWeekend, workingDays } from '../time';

interface Span {
  from: IsoDate;
  to: IsoDate;
  half?: Half | null;
}

/** `reqDays` (ui.js:12-13): working days, a half day is 0.5 (0 on an off day). */
export const reqDays = (r: Span, holidays: HolidayLookup): number =>
  r.half ? (isOff(r.from, holidays) ? 0 : 0.5) : workingDays(r.from, r.to, holidays).length;

/** Why a range counts fewer days (ui.js:15-20). */
export function notCounted(r: Span, holidays: ReadonlyMap<IsoDate, string>): string {
  const days = eachDay(r.from, r.to);
  const h = days.filter((x) => holidays.has(x));
  const w = days.filter((x) => !holidays.has(x) && isWeekend(x)).length;
  const out: string[] = [];

  if (h.length) {
    out.push(
      `${h.map((x) => `${holidays.get(x) ?? ''} (${fmt(x, { month: 'short', day: 'numeric' })})`).join(' and ')} ${h.length === 1 ? 'is a public holiday and is' : 'are public holidays and are'} not counted.`,
    );
  }
  if (w) out.push(`${String(w)} weekend ${w === 1 ? 'day is' : 'days are'} not counted.`);

  return out.join(' ');
}

/** Working days of a request inside [from, to] (half day 0.5). */
export function daysInside(r: Span, from: IsoDate, to: IsoDate, holidays: HolidayLookup): number {
  if (r.half) return r.from >= from && r.from <= to ? reqDays(r, holidays) : 0;
  const a = r.from > from ? r.from : from;
  const b = r.to < to ? r.to : to;

  return a > b ? 0 : workingDays(a, b, holidays).length;
}
