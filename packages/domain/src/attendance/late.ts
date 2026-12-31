import type { DayStatus, IsoDate, LateRow, OfficeTime, WarningStatus } from '@repo/types';

import { clock } from '../format';

/** attendance.js:64 */
export const LATE_STEPS = [
  'Reminder sent',
  'Coaching notice to employee, lead and HR',
  'Formal warning due',
  'HR and manager review',
] as const;

/** The step for the n-th late day of a month (attendance.js:65-70, D12). */
export function lateStepText(
  n: number,
  status: DayStatus,
  t: Pick<OfficeTime, 'monthlyLateLimit' | 'latestArrival'>,
): string {
  const L = t.monthlyLateLimit;

  if (n <= L)
    return status === 'warn'
      ? 'Allowance used'
      : `After ${clock(t.latestArrival).replace(/ [AP]M$/, '')}, HR review`; // "After 9:30" (attendance.js:68)

  return LATE_STEPS[Math.min(n - L - 1, LATE_STEPS.length - 1)] ?? LATE_STEPS[3];
}

/** "Late #2: Allowance used" under the result chip. */
export const lateNote = (n: number, step: string): string => `Late #${String(n)}: ${step}`;

/** The Attendance Policy asks for a formal warning from this many late days in a month. */
export const warnFrom = (limit: number): number => limit + 3;

type Step = LateRow['step'];

/** `warnChip(w)` (late.js). */
export const WARNING_CHIP: Record<WarningStatus, Step> = {
  ISSUED: { kind: 'warn', text: 'Waiting for employee' },
  EXPLAINED: { kind: 'warn', text: 'Waiting for HR' },
  CONFIRMED: { kind: 'bad', text: 'Warning confirmed' },
  WITHDRAWN: { kind: 'neutral', text: 'Warning withdrawn' },
};

export const isWarningOpen = (status: WarningStatus): boolean =>
  status === 'ISSUED' || status === 'EXPLAINED';

/** The step someone is at this month (`stepChip`, late.js). */
export function lateStage(late: number, limit: number, warning: WarningStatus | null): Step {
  if (warning) return WARNING_CHIP[warning];
  const over = late - limit;
  if (over >= 3) return { kind: 'bad', text: 'Warning due' };
  if (over === 2) return { kind: 'warn', text: 'Coaching notice sent' };
  if (over === 1) return { kind: 'warn', text: 'Reminder sent' };

  return late
    ? { kind: 'neutral', text: 'Within the allowance' }
    : { kind: 'ok', text: 'No late days' };
}

/**
 * HR can warn someone below them who is past the allowance (`canWarn`, late.js). After a
 * decision, a new warning needs a new late day.
 */
export const canWarn = (i: {
  /** The actor manages people and is above this person. */
  manages: boolean;
  late: number;
  limit: number;
  lastLateDay: IsoDate | null;
  /** This month's latest warning. */
  warning: { status: WarningStatus; decidedOn: IsoDate | null } | null;
}): boolean =>
  i.manages &&
  i.late > i.limit &&
  (!i.warning ||
    (!isWarningOpen(i.warning.status) &&
      i.lastLateDay !== null &&
      i.warning.decidedOn !== null &&
      i.lastLateDay > i.warning.decidedOn));
