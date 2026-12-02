import type { IsoDate, Minutes } from '@repo/types';

import { clock, wd } from '../format';
import { addDays, type HolidayLookup, isOff } from '../time';
import type { DayRecord } from './day-record';
import type { FieldError } from './office-time';

/** How many working days back a correction may be requested (D2). */
export const FIX_WINDOW = 2;

/** The latest 2 working days counting back from today, today included when it is one (D2). */
export function fixDays(today: IsoDate, holidays: HolidayLookup): IsoDate[] {
  const out: IsoDate[] = [];

  // Bounded: no calendar has 60 days off in a row.
  for (let d = today, i = 0; out.length < FIX_WINDOW && i < 60; d = addDays(d, -1), i += 1) {
    if (!isOff(d, holidays)) out.push(d);
  }

  return out;
}

/** canCorrect (attendance.js:18) for the person's own day. */
export const canCorrect = (input: {
  hasCorrections: boolean;
  record: Pick<DayRecord, 'date' | 'status' | 'result'>;
  /** A correction exists for (person, date) in any status. */
  hasCorrection: boolean;
  fixDays: readonly IsoDate[];
}): boolean =>
  input.hasCorrections &&
  input.record.status !== 'leave' &&
  input.record.result !== 'NOT_EMPLOYED' &&
  input.record.result !== 'HALF_DAY_LEAVE' &&
  !input.hasCorrection &&
  input.fixDays.includes(input.record.date);

/** The toast when a correction cannot be requested (attendance.js:155, D2). */
export const notEligibleMessage = (hasCorrection: boolean): string =>
  hasCorrection
    ? 'You have already requested a correction for this day'
    : 'Corrections can only be requested for the latest 2 working days';

export const REQUIRED = 'This field is required.';

/** Time-change checks (attendance.js:161-163). */
export function validateCorrectionTimes(input: {
  date: IsoDate;
  today: IsoDate;
  nowMinutes: Minutes;
  /** Today, clocked in and not out: clock-out may stay empty. */
  live: boolean;
  clockIn: Minutes | null | undefined;
  clockOut: Minutes | null | undefined;
}): FieldError<'clockIn' | 'clockOut'> | null {
  const { clockIn, clockOut } = input;

  if (clockIn === null || clockIn === undefined) return { field: 'clockIn', message: REQUIRED };
  if ((clockOut === null || clockOut === undefined) && !input.live && input.date !== input.today)
    return { field: 'clockOut', message: REQUIRED };
  if (clockOut !== null && clockOut !== undefined && clockOut <= clockIn)
    return { field: 'clockOut', message: 'Clock out must be after clock in.' };
  if (input.date === input.today) {
    if (clockIn > input.nowMinutes)
      return { field: 'clockIn', message: 'Use a time that has already passed.' };
    if (clockOut !== null && clockOut !== undefined && clockOut > input.nowMinutes)
      return { field: 'clockOut', message: 'Use a time that has already passed.' };
  }

  return null;
}

/** Request dialog info line (attendance.js:138). */
export const recordedText = (
  r: Pick<DayRecord, 'date' | 'clockIn' | 'clockOut' | 'live'>,
): string =>
  `Recorded for ${wd(r.date)}: ${
    r.clockIn === null
      ? 'no clock in'
      : `${clock(r.clockIn)} to ${r.live || r.clockOut === null ? 'now' : clock(r.clockOut)}`
  }.`;

/** The exception note; managers other than the person see who allowed it and why (attendance.js:26). */
export const exceptionNote = (input: {
  visible: boolean;
  byName: string;
  evidenceName: string | null;
  reason: string;
}): string =>
  input.visible
    ? `Allowed by ${input.byName}${input.evidenceName ? ` (${input.evidenceName})` : ''}: ${input.reason}`
    : 'Allowed by HR.';

/** Reason stored on the exception when a correction is approved as one (attendance.js:170). */
export const exceptionReason = (requestReason: string, note: string | null | undefined): string =>
  requestReason + (note ? ` ${note}` : '');
