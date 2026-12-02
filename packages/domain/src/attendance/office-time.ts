import type { IsoDate, Minutes, OfficeTime } from '@repo/types';

import { clock, fmt, hm } from '../format';

/** The version in force on `d`: greatest `effectiveFrom <= d` (time.js:5). */
export function officeTimeOn(versions: readonly OfficeTime[], d: IsoDate): OfficeTime {
  let found: OfficeTime | undefined;

  for (const v of versions) {
    if (v.effectiveFrom <= d && (!found || v.effectiveFrom > found.effectiveFrom)) found = v;
  }

  if (!found) throw new Error(`No office time is in force on ${d}.`);

  return found;
}

/** The pending change, if any: the version starting after today (time.js:7). */
export const upcomingOfficeTime = (
  versions: readonly OfficeTime[],
  today: IsoDate,
): OfficeTime | null =>
  versions
    .filter((v) => v.effectiveFrom > today)
    .sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom))[0] ?? null;

/** time.js:10 */
export const shiftText = (t: Pick<OfficeTime, 'start' | 'end' | 'graceMinutes'>): string =>
  `Shift ${clock(t.start)} to ${clock(t.end)}. Late after ${clock(t.start + t.graceMinutes)}.`;

/** Working minutes of a full day, the break left out (time.js:12, using t's own break). */
export const fullDay = (t: Pick<OfficeTime, 'start' | 'end' | 'breakStart' | 'breakEnd'>): number =>
  t.end - t.start - Math.max(0, Math.min(t.end, t.breakEnd) - Math.max(t.start, t.breakStart));

/** The editable fields, as the form and the API name them. */
export type OfficeTimeField =
  'start' | 'end' | 'graceMinutes' | 'latestArrival' | 'monthlyLateLimit';

/** time.js:14-17 */
export const TIME_FIELDS: readonly (readonly [OfficeTimeField, string, 'time' | 'number'])[] = [
  ['start', 'Office starts', 'time'],
  ['end', 'Office ends', 'time'],
  ['graceMinutes', 'Grace period in minutes', 'number'],
  ['latestArrival', 'Latest allowed arrival', 'time'],
  ['monthlyLateLimit', 'Allowed late arrivals each month', 'number'],
];

/** time.js:18 */
export const timeShow = (field: OfficeTimeField, v: number): string =>
  field === 'graceMinutes'
    ? v === 1
      ? '1 minute'
      : `${String(v)} minutes`
    : field === 'monthlyLateLimit'
      ? String(v)
      : clock(v);

/** The form values; numbers are NaN when a field is not filled in correctly. */
export type OfficeTimeDraft = Record<OfficeTimeField, number>;

/** The live preview line under the grace period card (time.js:38-43). */
export function officeTimePreview(
  t: OfficeTimeDraft,
  breakOf: Pick<OfficeTime, 'breakStart' | 'breakEnd'>,
): string {
  if (Object.values(t).some(Number.isNaN)) return 'Fill in every field to see the result.';
  const graceEnd = clock(t.start + t.graceMinutes);

  if (t.latestArrival < t.start + t.graceMinutes)
    return `On time until ${graceEnd}. The latest allowed arrival must be ${graceEnd} or later.`;

  const times = t.monthlyLateLimit === 1 ? '1 time' : `${String(t.monthlyLateLimit)} times`;
  const day = hm(Math.max(0, fullDay({ ...breakOf, start: t.start, end: t.end })));

  return `On time until ${clock(t.start)}. Grace time until ${graceEnd}. Allowed late arrival until ${clock(t.latestArrival)}, ${times} a month. A full day is ${day} of work.`;
}

export interface FieldError<F extends string> {
  field: F;
  message: string;
}

const whole = (n: number, max: number): boolean => Number.isInteger(n) && n >= 0 && n <= max;

/** Save checks in prototype order; the first failure wins (time.js:47-52). */
export function validateOfficeTime(
  t: OfficeTimeDraft & { startsOn: IsoDate },
  today: IsoDate,
): FieldError<OfficeTimeField | 'startsOn'> | null {
  if (t.end <= t.start) return { field: 'end', message: 'Office must end after it starts.' };
  if (!whole(t.graceMinutes, 120))
    return { field: 'graceMinutes', message: 'Enter a whole number from 0 to 120.' };
  if (t.latestArrival < t.start + t.graceMinutes)
    return { field: 'latestArrival', message: `Use ${clock(t.start + t.graceMinutes)} or later.` };
  if (t.latestArrival >= t.end)
    return { field: 'latestArrival', message: 'Use a time before office ends.' };
  if (!whole(t.monthlyLateLimit, 31))
    return { field: 'monthlyLateLimit', message: 'Enter a whole number from 0 to 31.' };
  if (t.startsOn < today) return { field: 'startsOn', message: 'Choose today or a later date.' };

  return null;
}

/** What a save is compared with (time.js:53). */
export const officeTimeBase = (
  current: OfficeTime,
  upcoming: OfficeTime | null,
  startsOn: IsoDate,
  today: IsoDate,
): OfficeTime => (startsOn > today && !upcoming ? current : (upcoming ?? current));

export interface OfficeTimeDiffLine {
  field: OfficeTimeField;
  setting: string;
  before: string;
  after: string;
}

export const officeTimeDiff = (base: OfficeTime, t: OfficeTimeDraft): OfficeTimeDiffLine[] =>
  TIME_FIELDS.filter(([k]) => base[k] !== t[k]).map(([k, label]) => ({
    field: k,
    setting: label,
    before: timeShow(k, base[k]),
    after: timeShow(k, t[k]),
  }));

/** "Nothing has changed" (time.js:54-55). */
export const officeTimeUnchanged = (
  diff: readonly OfficeTimeDiffLine[],
  startsOn: IsoDate,
  upcoming: OfficeTime | null,
  today: IsoDate,
): boolean => diff.length === 0 && (startsOn === (upcoming?.effectiveFrom ?? today) || !upcoming);

/** Confirm dialog text (time.js:59). */
export const officeTimeConfirmText = (
  diff: readonly OfficeTimeDiffLine[],
  startsOn: IsoDate,
  today: IsoDate,
): string =>
  `${diff.map((l) => `${l.setting}: ${l.before} to ${l.after}`).join('. ')}${diff.length ? '. ' : ''}${
    startsOn === today
      ? 'Starts today, also for people who have already clocked in today.'
      : `Starts on ${fmt(startsOn)}.`
  } Past days do not change.`;

/** Banner above the form while a change is pending (time.js:24). */
export const upcomingBanner = (upcoming: OfficeTime, current: OfficeTime): string =>
  `New times start on ${fmt(upcoming.effectiveFrom)}. Until then: ${shiftText(current)}`;

/** The minute an employee must arrive by to be on time (time.js:8). */
export const onTimeBy = (t: OfficeTime): Minutes => t.start + t.graceMinutes;
