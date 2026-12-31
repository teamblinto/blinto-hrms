import type { Half, IsoDate, LeaveType } from '@repo/types';

import { fmt } from '../format';
import { eachDay, type HolidayLookup, isOff, isWeekend, workingDays } from '../time';
import { everyDay } from './categories';
import type { LeaveWorld } from './world';

interface Span {
  from: IsoDate;
  to: IsoDate;
  half?: Half | null;
}

interface TypedSpan extends Span {
  type: LeaveType | null;
}

type DayWorld = Pick<LeaveWorld, 'categories' | 'holidays'>;

/** Working days of a span, a half day is 0.5 (0 on an off day) (`workDays`, ui.js). */
export const reqDays = (r: Span, holidays: HolidayLookup): number =>
  r.half ? (isOff(r.from, holidays) ? 0 : 0.5) : workingDays(r.from, r.to, holidays).length;

/** Leave days of a request (`reqDays`, ui.js): some categories count every calendar day. */
export const leaveDays = (world: DayWorld, r: TypedSpan): number =>
  everyDay(world, r.type) ? eachDay(r.from, r.to).length : reqDays(r, world.holidays);

/** Why a range counts fewer days (ui.js). */
export function notCounted(world: DayWorld, r: TypedSpan): string {
  if (everyDay(world, r.type))
    return 'Every calendar day counts for this leave, also weekends and public holidays.';
  const { holidays } = world;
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

/** Leave days of a request inside [from, to]. */
export function daysInside(world: DayWorld, r: TypedSpan, from: IsoDate, to: IsoDate): number {
  if (r.half) return r.from >= from && r.from <= to ? leaveDays(world, r) : 0;
  const a = r.from > from ? r.from : from;
  const b = r.to < to ? r.to : to;

  return a > b ? 0 : leaveDays(world, { ...r, from: a, to: b });
}
