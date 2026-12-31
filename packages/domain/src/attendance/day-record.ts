import type {
  DayResult,
  DayStatus,
  Half,
  IsoDate,
  Minutes,
  OfficeTime,
  Whereabouts,
} from '@repo/types';

import { span } from '../time';
import { lateStepText } from './late';

export type DayLeave = 'FULL' | 'AM' | 'PM' | null;

/** One person, one day, as loaded (approved TIME corrections already written into the times). */
export interface DayInput {
  date: IsoDate;
  /** Not a weekend or holiday. Only working days get a late number. */
  working: boolean;
  officeTime: OfficeTime;
  leave: DayLeave;
  clockIn: Minutes | null;
  clockOut: Minutes | null;
  /** An attendance exception exists for (person, date). */
  excused: boolean;
}

export interface DayContext {
  joinedOn: IsoDate;
  today: IsoDate;
  nowMinutes: Minutes;
}

export interface DayRecord {
  date: IsoDate;
  working: boolean;
  officeTime: OfficeTime;
  clockIn: Minutes | null;
  clockOut: Minutes | null;
  live: boolean;
  workedMinutes: number | null;
  status: DayStatus;
  result: DayResult;
  /** The record before any exception could be excused (charts.js:14). */
  excusable: boolean;
  /** Approved half day leave on a day with a clock in. */
  half: Half | null;
  /** The exception overlay was applied. */
  excused: boolean;
  lateNo: number | null;
  lateStep: string | null;
}

export const isLate = (s: DayStatus): boolean => s === 'warn' || s === 'bad';

/** On time by the start, grace time to start + grace, late after it (ui.js:28-34). */
export function arrival(
  inAt: Minutes,
  t: Pick<OfficeTime, 'start' | 'graceMinutes' | 'latestArrival'>,
): { status: DayStatus; result: DayResult } {
  if (inAt <= t.start) return { status: 'ok', result: 'ON_TIME' };
  if (inAt <= t.start + t.graceMinutes) return { status: 'ok', result: 'GRACE' };

  return inAt <= t.latestArrival
    ? { status: 'warn', result: 'LATE_ALLOWANCE' }
    : { status: 'bad', result: 'LATE_REVIEW' };
}

/**
 * Arrival on a day with half day leave (`dayRecord`, charts.js): after a morning off, work starts
 * when the break ends.
 */
export function halfDayArrival(
  inAt: Minutes,
  half: Half,
  t: Pick<OfficeTime, 'start' | 'graceMinutes' | 'latestArrival' | 'breakEnd'>,
): { status: DayStatus; result: DayResult } {
  if (half === 'PM' || inAt > t.breakEnd + t.graceMinutes) return arrival(inAt, t);

  return { status: 'ok', result: inAt <= t.breakEnd ? 'ON_TIME' : 'GRACE' };
}

/** charts.js:14: late, or a past working day with no clock-in. */
export const excusableDay = (
  r: Pick<DayRecord, 'status' | 'result'>,
  date: IsoDate,
  today: IsoDate,
): boolean =>
  isLate(r.status) || (r.status === 'none' && r.result !== 'NOT_EMPLOYED' && date < today);

/** SPEC §7.4 steps 1–7 for one day (no late numbering). */
export function baseDay(i: DayInput, ctx: DayContext): DayRecord {
  const plain = { date: i.date, working: i.working, officeTime: i.officeTime };
  const empty = { clockIn: null, clockOut: null, live: false, workedMinutes: null };
  const late = { half: null, excused: false, lateNo: null, lateStep: null };

  if (i.date < ctx.joinedOn)
    return {
      ...plain,
      ...empty,
      ...late,
      status: 'none',
      result: 'NOT_EMPLOYED',
      excusable: false,
    };
  if (i.leave === 'FULL')
    return { ...plain, ...empty, ...late, status: 'leave', result: 'ON_LEAVE', excusable: false };

  let r: DayRecord;

  if (i.clockIn === null) {
    r = { ...plain, ...empty, ...late, status: 'none', result: 'NOT_CLOCKED_IN', excusable: false };
  } else {
    const live = i.date === ctx.today && i.clockOut === null;
    const worked = live
      ? span(i.clockIn, ctx.nowMinutes, i.officeTime)
      : i.clockOut === null
        ? null
        : span(i.clockIn, i.clockOut, i.officeTime);
    const judged = i.leave
      ? halfDayArrival(i.clockIn, i.leave, i.officeTime)
      : arrival(i.clockIn, i.officeTime);

    r = {
      ...plain,
      clockIn: i.clockIn,
      clockOut: i.clockOut,
      live,
      workedMinutes: worked,
      ...late,
      ...judged,
      half: i.leave,
      excusable: false,
    };
  }

  r.excusable = excusableDay(r, i.date, ctx.today);

  return i.excused && r.excusable ? { ...r, status: 'ok', result: 'EXCEPTION', excused: true } : r;
}

/**
 * Day records for one person, ascending, with late numbers (§7.4 step 8, §7.5). The late count
 * restarts each month, so `inputs` must start on the 1st of the earliest month that matters.
 */
export function dayRecords(inputs: readonly DayInput[], ctx: DayContext): DayRecord[] {
  let month = '';
  let n = 0;

  return [...inputs]
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((input) => {
      const r = baseDay(input, ctx);

      if (input.date.slice(0, 7) !== month) {
        month = input.date.slice(0, 7);
        n = 0;
      }

      if (!r.working || !isLate(r.status)) return r;
      n += 1;
      const L = r.officeTime.monthlyLateLimit;

      return {
        ...r,
        lateNo: n,
        lateStep: lateStepText(n, r.status, r.officeTime),
        result: n > L && r.status === 'warn' ? 'LATE' : r.result,
      };
    });
}

/** dayChip labels (attendance.js:22, SPEC §7.4). */
export const RESULT_LABEL: Record<DayResult, string> = {
  ON_TIME: 'On time',
  GRACE: 'Grace time',
  LATE_ALLOWANCE: 'Late',
  LATE_REVIEW: 'Late',
  LATE: 'Late',
  ON_LEAVE: 'On leave',
  EXCEPTION: 'Exception',
  NOT_CLOCKED_IN: 'Not clocked in',
  NOT_EMPLOYED: 'Not employed yet',
};

/** Chip kind per result ('' = neutral). */
export const RESULT_CHIP: Record<DayResult, 'ok' | 'info' | 'warn' | 'bad' | ''> = {
  ON_TIME: 'ok',
  GRACE: 'info',
  LATE_ALLOWANCE: 'warn',
  LATE_REVIEW: 'bad',
  LATE: 'warn',
  ON_LEAVE: '',
  EXCEPTION: 'info',
  NOT_CLOCKED_IN: '',
  NOT_EMPLOYED: '',
};

/** home.js:5-11 with D7 (no WFH). */
export function whereabouts(r: Pick<DayRecord, 'status' | 'clockIn' | 'live'>): Whereabouts {
  if (r.status === 'leave') return 'ON_LEAVE';
  if (r.clockIn === null) return 'NOT_IN_YET';

  return r.live ? 'IN_OFFICE' : 'LEFT';
}

/** The notes under a result (`dayChip`, `halfNote`, attendance.js): what a late arrival means. */
export const resultNotes = (r: Pick<DayRecord, 'result' | 'half'>): string[] => [
  ...(r.result === 'LATE_ALLOWANCE' ? ['Allowance used'] : []),
  ...(r.result === 'LATE_REVIEW' ? ['HR review'] : []),
  ...(r.half ? [`Half day, ${r.half === 'AM' ? 'morning' : 'afternoon'}`] : []),
];
