import type { IsoDate, Minutes, OfficeTime } from '@repo/types';

/** Anything that answers "is this date an active holiday" (a Set of dates, or a Map date → name). */
export interface HolidayLookup {
  has(date: IsoDate): boolean;
}

const DAY_MS = 864e5;
const EACH_DAY_CAP = 400;

const utc = (d: IsoDate): Date => new Date(`${d}T00:00:00Z`);
const iso = (d: Date): IsoDate => d.toISOString().slice(0, 10);

export const pad2 = (n: number): string => String(n).padStart(2, '0');

export const addDays = (d: IsoDate, n: number): IsoDate =>
  iso(new Date(utc(d).getTime() + n * DAY_MS));

export const daysBetween = (a: IsoDate, b: IsoDate): number =>
  Math.round((utc(b).getTime() - utc(a).getTime()) / DAY_MS);

/** Every date from a to b inclusive, at most 400 (ui.js:11). */
export function eachDay(a: IsoDate, b: IsoDate): IsoDate[] {
  const out: IsoDate[] = [];
  for (let d = a; d <= b && out.length < EACH_DAY_CAP; d = addDays(d, 1)) out.push(d);
  return out;
}

export const isWeekend = (d: IsoDate): boolean => [0, 6].includes(utc(d).getUTCDay());

/** Saturday, Sunday or an active holiday (ui.js:10). */
export const isOff = (d: IsoDate, holidays: HolidayLookup): boolean =>
  isWeekend(d) || holidays.has(d);

/** Dates in [a, b] that are not off. */
export const workingDays = (a: IsoDate, b: IsoDate, holidays: HolidayLookup): IsoDate[] =>
  eachDay(a, b).filter((d) => !isOff(d, holidays));

/** Working days from the 1st of today's month to today (charts.js:4). */
export const monthDays = (today: IsoDate, holidays: HolidayLookup): IsoDate[] =>
  workingDays(`${today.slice(0, 8)}01`, today, holidays);

/** Accepts "8:40 AM", "840am", "8 pm" or "20:40". Returns "HH:MM", or '' when it is not a time (timepicker.js:4-11). */
export function parseTime(text: string): string {
  const m = /^(\d{1,2})(?::?([0-5]\d))?\s*([ap])?\.?(?:m\.?)?$/i.exec(text.trim());
  if (!m) return '';
  let h = Number(m[1]);
  const ap = (m[3] ?? '').toLowerCase();
  if (ap ? h < 1 || h > 12 : h > 23) return '';
  if (ap) h = (h % 12) + (ap === 'p' ? 12 : 0);
  return `${pad2(h)}:${m[2] ?? '00'}`;
}

/** "HH:MM" → minutes since midnight. */
export const toMinutes = (hhmm: string): Minutes =>
  Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

/** Default trial end: three months on, minus a day; keeps JS Date.UTC month overflow (people.js:8). */
export function threeMonths(d: IsoDate): IsoDate {
  const x = utc(d);
  return addDays(
    iso(new Date(Date.UTC(x.getUTCFullYear(), x.getUTCMonth() + 3, x.getUTCDate()))),
    -1,
  );
}

/** Worked minutes between clock-in and clock-out minus the break overlap, floored at 0 (charts.js:8). */
export function span(
  inAt: Minutes,
  outAt: Minutes,
  t: Pick<OfficeTime, 'breakStart' | 'breakEnd'>,
): number {
  const breakOverlap = Math.max(0, Math.min(outAt, t.breakEnd) - Math.max(inAt, t.breakStart));
  return Math.max(0, outAt - inAt - breakOverlap);
}
