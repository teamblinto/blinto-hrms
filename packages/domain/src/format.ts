import { type Half, type IsoDate, type Minutes, UNPAID_LEAVE_NAME } from '@repo/types';

export const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

/** en-US date text of a business date (ui.js:8). */
export const fmt = (
  d: IsoDate,
  o: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric', year: 'numeric' },
): string => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-US', { ...o, timeZone: 'UTC' });

/** "Dec 16" */
export const md = (d: IsoDate): string => fmt(d, { month: 'short', day: 'numeric' });
/** "Wed, Dec 16" */
export const wd = (d: IsoDate): string =>
  fmt(d, { weekday: 'short', month: 'short', day: 'numeric' });

/** 510 → "8:30 AM" (charts.js:6) */
export const clock = (m: Minutes): string =>
  `${Math.floor(m / 60) % 12 || 12}:${String(m % 60).padStart(2, '0')} ${m >= 720 ? 'PM' : 'AM'}`;

/** 485 → "8h 5m" (charts.js:7) */
export const hm = (m: number): string => `${Math.floor(m / 60)}h ${m % 60}m`;

const singular = (n: number): boolean => n === 1 || n === 0.5;

export const dayLabel = (n: number): string => `${n} ${singular(n) ? 'day' : 'days'}`;
export const paidDays = (n: number): string => `${n}${singular(n) ? ' paid day' : ' paid days'}`;

/** "Dec 3, 2026", "Dec 3, 2026, AM" or "Dec 3 to Dec 5, 2026" (ui.js:23) */
export const range = (r: { from: IsoDate; to: IsoDate; half?: Half | null }): string =>
  r.from === r.to ? fmt(r.from) + (r.half ? `, ${r.half}` : '') : `${md(r.from)} to ${fmt(r.to)}`;

/** typeWord (entitle.js): "Annual leave", but "Leave without pay". Takes the category's name. */
export const typeLabel = (name: string): string =>
  name === UNPAID_LEAVE_NAME ? name : `${name} leave`;

/** period(type) */
export const period = (type: 'PROBATION' | 'INTERN'): 'probation' | 'internship' =>
  type === 'INTERN' ? 'internship' : 'probation';

/** Period(type) */
export const Period = (type: 'PROBATION' | 'INTERN'): 'Probation' | 'Internship' =>
  type === 'INTERN' ? 'Internship' : 'Probation';
