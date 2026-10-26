/**
 * How a leave's length and its half are worded, in one place.
 *
 * A half day reads "Half day · First half (0.5 day)" wherever it appears -- the history, the
 * decision queue, the conflict groups -- so nobody has to work out from "0.5" which half of
 * which day somebody is away.
 */

export type HalfDayPeriodValue = 'FIRST_HALF' | 'SECOND_HALF';

export function halfDayLabel(period: HalfDayPeriodValue | null): string {
  if (period === 'FIRST_HALF') {
    return 'First half';
  }

  return period === 'SECOND_HALF' ? 'Second half' : 'Half day';
}

/** `1 day`, `0.5 day`, `2.5 days`. */
export function describeDays(days: number): string {
  return `${String(days)} ${days === 1 || days === 0.5 ? 'day' : 'days'}`;
}

export function describeDuration(request: {
  durationType: 'FULL_DAY' | 'HALF_DAY';
  halfDayPeriod: HalfDayPeriodValue | null;
  durationDays: number;
}): string {
  if (request.durationType === 'HALF_DAY') {
    return `Half day · ${halfDayLabel(request.halfDayPeriod)} (${describeDays(request.durationDays)})`;
  }

  return describeDays(request.durationDays);
}

/** "Casual Leave" or "Annual Leave (expected)" while a request still waits for HR. */
export function describeDeduction(request: {
  chargedLeaveTypeName: string;
  status: string;
}): string {
  return request.status === 'pending'
    ? `${request.chargedLeaveTypeName} (expected)`
    : request.chargedLeaveTypeName;
}
