import type { DayStatus, OfficeTime } from '@repo/types';

import { clock } from '../format';

/** attendance.js:64 */
export const LATE_STEPS = [
  'Reminder sent',
  'Coaching notice to employee, lead and HR',
  'Formal warning, waiting for HR review',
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

/** 1st, 2nd, 3rd, 4th … 11th, 12th, 13th, 21st. */
export function ordinal(n: number): string {
  const tens = n % 100;
  const suffix =
    tens >= 11 && tens <= 13
      ? 'th'
      : (({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] ?? 'th');

  return `${String(n)}${suffix}`;
}

/** Follow-ups card footer (attendance.js:74, generalised to the limit). */
export const followUpFooter = (limit: number): string =>
  `From the ${ordinal(limit + 1)} late arrival in a month: reminder, coaching notice, formal warning, then HR and manager review.`;

/**
 * A follow-up row when this month's late count is past the limit (attendance.js:72-75).
 * `lates` are the month's late days in date order, each with its step text.
 */
export function lateFollowUp(
  lates: readonly { lateStep: string | null }[],
  limit: number,
): { lateCount: number; step: string; severe: boolean } | null {
  const last = lates.at(-1);

  if (lates.length <= limit || !last) return null;

  return { lateCount: lates.length, step: last.lateStep ?? '', severe: lates.length - limit >= 3 };
}
