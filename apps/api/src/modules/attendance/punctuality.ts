import type { PunctualityReport, PunctualityRow } from '@repo/types';

/**
 * One employee's month, as the counting stage produces it.
 *
 * Deliberately not the entity: everything here has already been resolved -- which days the
 * office was open *for this person*, and how their clock-ins were classified against the
 * policy in force on each day -- so the banding below is arithmetic and can be read as such.
 */
export interface PunctualityInput {
  fullName: string;
  workingDays: number;
  lateDays: number;
  /** Days with a clock-in at or before the policy's cut-off. */
  onTimeDays: number;
}

/**
 * Which part of a month a report actually covers: all of it, up to today.
 *
 * The whole month from its first day, deliberately, and this is the one place worth saying
 * why. The attendance *score* refuses to look before `SCORE_STARTS_ON` -- the day this
 * organisation decided to start counting lateness against people -- so the same employee can
 * sit in a worse band here than his own score puts him in. That divergence was asked for:
 * this report answers "what does the attendance data say about this month", not "what are we
 * holding people to", and the two are different questions. Do not quietly align them.
 *
 * The far end is clamped, and that clamp is not optional: on the third of the month nobody
 * has worked twenty days, and a denominator that says they have reports the entire workforce
 * as two-thirds absent.
 *
 * `to` before `from` means there is nothing to count -- a month not yet begun. The caller
 * checks for that rather than this returning a null window.
 */
export function countingWindow(
  monthStart: string,
  monthEnd: string,
  today: string,
): { from: string; to: string } {
  return { from: monthStart, to: monthEnd < today ? monthEnd : today };
}

/** Where the bands fall, in late days. Category D is everything past the last of them. */
const BAND_LIMITS = [0, 1, 2] as const;

/**
 * Days present as a percentage of days the office was open for them.
 *
 * Zero working days answers zero rather than dividing: somebody who joined yesterday, or
 * whose month so far is entirely holiday, has no attendance to report and a report saying
 * "0%" is at least false in a way a reader can see, where `NaN` would travel through JSON as
 * `null` and be read as a missing field.
 */
export function attendanceRate(present: number, workingDays: number): number {
  if (workingDays <= 0) {
    return 0;
  }

  return Math.round((present / workingDays) * 1000) / 10;
}

/**
 * Which band an employee falls in, by late days alone.
 *
 * Absence deliberately does not move anybody: the question the bands answer is "how often
 * were they late", and somebody away for a fortnight who was punctual whenever they came in
 * was not late. How much of the month they were actually there is in `attendanceRate`, where
 * a reader can see it and weigh it themselves.
 */
export function bandFor(lateDays: number): 'A' | 'B' | 'C' | 'D' {
  if (lateDays <= BAND_LIMITS[0]) return 'A';
  if (lateDays === BAND_LIMITS[1]) return 'B';
  if (lateDays === BAND_LIMITS[2]) return 'C';

  return 'D';
}

/** One employee's row, with the derived figure filled in. */
export function toRow(input: PunctualityInput): PunctualityRow {
  return {
    fullName: input.fullName,
    workingDays: input.workingDays,
    lateDays: input.lateDays,
    onTimeDays: input.onTimeDays,
    attendanceRate: attendanceRate(input.lateDays + input.onTimeDays, input.workingDays),
  };
}

/**
 * Everybody's month, sorted into the four bands.
 *
 * Within a band, worst first and then by name: a reader scanning category D wants the person
 * who was late nine times before the one who was late three, and two people late the same
 * number of times should appear in an order that does not change between calls.
 */
export function buildPunctualityReport(
  month: string,
  window: { countedFrom: string; countedTo: string },
  employees: readonly PunctualityInput[],
): PunctualityReport {
  const report: PunctualityReport = {
    month,
    countedFrom: window.countedFrom,
    countedTo: window.countedTo,
    A: [],
    B: [],
    C: [],
    D: [],
  };

  const ordered = [...employees].sort(
    (left, right) => right.lateDays - left.lateDays || left.fullName.localeCompare(right.fullName),
  );

  for (const employee of ordered) {
    report[bandFor(employee.lateDays)].push(toRow(employee));
  }

  return report;
}
