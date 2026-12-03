import { clock, hm } from '@repo/domain';
import type { AttendanceDay, AttendanceMonth } from '@repo/types';

/** Clock in cell: time or "None". */
export const inText = (d: Pick<AttendanceDay, 'clockIn'>): string =>
  d.clockIn === null ? 'None' : clock(d.clockIn);
/** Clock out cell: "Working" on a live day, time or "None". */
export const outText = (d: Pick<AttendanceDay, 'clockOut' | 'live'>): string =>
  d.live ? 'Working' : d.clockOut === null ? 'None' : clock(d.clockOut);
/** `workedText` (attendance.js:27). */
export const workedText = (d: Pick<AttendanceDay, 'clockIn' | 'workedMinutes' | 'live'>): string =>
  d.clockIn === null || d.workedMinutes === null
    ? ''
    : hm(d.workedMinutes) + (d.live ? ' so far' : '');

/** `YYYY-MM` for a year and month number. */
export const monthKey = (y: number, m: number): string =>
  `${String(y)}-${String(m).padStart(2, '0')}`;

/** The month a picker shows: picked year and month, clamped into [first, last] (attendance.js:39-45). */
export function clampMonth(
  pick: { y: number; m: number } | null,
  range: Pick<AttendanceMonth, 'firstMonth' | 'lastMonth'>,
): string {
  if (!pick) return range.lastMonth;
  let m = pick.m;
  if (monthKey(pick.y, m) > range.lastMonth) m = Number(range.lastMonth.slice(5));
  if (monthKey(pick.y, m) < range.firstMonth) m = Number(range.firstMonth.slice(5));

  return monthKey(pick.y, m);
}
