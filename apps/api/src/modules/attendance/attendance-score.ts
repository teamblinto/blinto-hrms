import type { AttendanceDay } from '@repo/types';

/**
 * Where every month starts.
 *
 * A score is a figure out of 100 that is spent down, not earned up. Nobody has to do anything
 * to hold it, which is the point: it measures departures from the policy rather than
 * attendance itself, and a month with nothing to report reads 100 without a single query.
 */
export const STARTING_SCORE = 100;

/**
 * Late arrivals the policy forgives each month before any deduction.
 *
 * Two, and they do not carry: the allowance is per month, so a clean January buys nothing in
 * February. Counted over days already classified `LATE`, which means past the policy's "late
 * after" -- an arrival inside the grace period was never late and does not spend one of these.
 */
export const FREE_LATE_ARRIVALS = 2;

/**
 * The day the score went live. Nothing before it is scored.
 *
 * The same protection the leave score has: the days before this were lived under no
 * announced rule, and a clock-in nobody was asked for cannot be held against anybody
 * afterwards. Fixed in code rather than configured, because it is a fact about this
 * deployment's history and not a policy anybody should be able to move.
 */
export const SCORE_STARTS_ON = '2026-09-18';

/** What each kind of departure costs. */
export const PENALTY = {
  /** Per late arrival beyond the monthly allowance. */
  excessLate: 10,
  /** Per unauthorised absence: a day missed with no leave asked for, or the manager's mark. */
  unauthorizedAbsence: 20,
} as const;

export interface ScoreCounts {
  /** Every late arrival in the month, allowance included. */
  lateCount: number;
  /** Days that count as unauthorised absences. */
  unauthorizedAbsenceCount: number;
}

/**
 * Late arrivals that actually cost anything.
 *
 * Never negative: a month with one late arrival has spent part of the allowance and owes
 * nothing, and `1 - 2` would otherwise hand back ten points for arriving late.
 */
export function excessLateCount(lateCount: number): number {
  return Math.max(0, lateCount - FREE_LATE_ARRIVALS);
}

/**
 * The floor.
 *
 * A score that stops at zero cannot say how much worse than nothing a month was, and that
 * is the intended reading. "Minus forty" is not a figure anybody acts on differently from
 * nought; it is a figure that makes the card look broken, and the people who need to know
 * a month was catastrophic can read the counts beneath it.
 */
export const MINIMUM_SCORE = 0;

/** The month's score: 100 minus the deductions, and never below the floor. */
export function attendanceScore(counts: ScoreCounts): number {
  const deducted =
    STARTING_SCORE -
    PENALTY.excessLate * excessLateCount(counts.lateCount) -
    PENALTY.unauthorizedAbsence * counts.unauthorizedAbsenceCount;

  return Math.max(MINIMUM_SCORE, deducted);
}

/**
 * Counts one person's month from the days themselves.
 *
 * Read from the filled series rather than from the stored records, so a day nobody came in
 * is a line that can be judged rather than a row that does not exist. What counts is a day
 * the series marks as *unauthorised* -- a working day missed with no leave asked for, or one
 * the employee's manager marked -- and nothing else. A gap under a leave request that is
 * still waiting, or was refused, is not one: a refusal taken anyway is charged on the leave
 * score, and charging it here as well would be the same day paid for twice.
 */
export function countMonth(days: readonly AttendanceDay[]): ScoreCounts {
  return {
    lateCount: days.filter((day) => day.attendanceStatus === 'LATE').length,
    unauthorizedAbsenceCount: days.filter((day) => day.unauthorizedAbsence !== null).length,
  };
}

/**
 * The days of a month that belong to this person's employment, and to the score.
 *
 * Without this, asking for a month before somebody joined scores them as absent on every
 * working day of it -- a hundred points of deductions for not yet having been hired. The
 * series cannot know: it synthesises an absence for any past working day with nothing
 * recorded, which is the right rule for somebody who was employed and the wrong one for
 * somebody who was not.
 *
 * A joining date settles it. Without one, the first day carrying any evidence of employment
 * does instead -- a clock-in, approved leave, a holiday -- and the absences before it are
 * dropped. Under-reporting a month nobody can reconstruct beats inventing absences from a
 * start date that was never recorded.
 *
 * And nothing before `startsOn`, whoever they are: the day the score went live is the first
 * day anybody can be scored on.
 */
export function countableDays(
  days: readonly AttendanceDay[],
  joinedOn: string | null,
  startsOn = SCORE_STARTS_ON,
): AttendanceDay[] {
  // The series answers newest first, and this reasons about "before" and "after".
  const ordered = [...days]
    .filter((day) => day.attendanceDate >= startsOn)
    .sort((left, right) => left.attendanceDate.localeCompare(right.attendanceDate));

  if (joinedOn) {
    return ordered.filter((day) => day.attendanceDate >= joinedOn);
  }

  const firstEvidence = ordered.findIndex((day) => day.attendanceStatus !== 'ABSENT');

  return firstEvidence < 0 ? [] : ordered.slice(firstEvidence);
}

/**
 * The first day of a month that counts for somebody: the later of the month's first day,
 * their joining date and the day the score went live. Published on the score so the card can
 * say "counted from the 18th" rather than leave a reader to wonder why a bad month reads 100.
 */
export function countedFrom(
  month: string,
  joinedOn: string | null,
  startsOn = SCORE_STARTS_ON,
): string {
  return [monthRange(month).from, joinedOn ?? '', startsOn].sort().at(-1) ?? startsOn;
}

/** `2026-09` for a date inside that month, in the organisation's own timezone. */
export function monthOf(date: string): string {
  return date.slice(0, 7);
}

/** The first and last calendar day of a `YYYY-MM` month. */
export function monthRange(month: string): { from: string; to: string } {
  const [year = 1970, index = 1] = month.split('-').map(Number);
  // Day 0 of the next month is the last day of this one, which sidesteps every leap-year and
  // 30-versus-31 question rather than encoding the answer.
  const last = new Date(Date.UTC(year, index, 0)).getUTCDate();

  return { from: `${month}-01`, to: `${month}-${String(last).padStart(2, '0')}` };
}
