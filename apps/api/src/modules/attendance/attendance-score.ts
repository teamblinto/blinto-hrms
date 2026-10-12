import type { AttendanceDay, AttendanceScoreCriterion } from '@repo/types';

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

/**
 * Each deduction in points, by criterion -- the figures an administrator may override.
 *
 * {@link attendanceScore} is 100 minus these, floored; kept as its own function so the
 * adjustment layer and the plain calculation cannot come to disagree about what each costs.
 */
export function attendanceDeductions(
  counts: ScoreCounts,
): Record<AttendanceScoreCriterion, number> {
  return {
    EXCESS_LATE: PENALTY.excessLate * excessLateCount(counts.lateCount),
    UNAUTHORIZED_ABSENCE: PENALTY.unauthorizedAbsence * counts.unauthorizedAbsenceCount,
  };
}

/**
 * Each criterion as the adjustment layer needs it: how many, what one costs, and the
 * deduction -- the count being the one an administrator may correct alongside the points.
 */
export function attendanceCriteria(
  counts: ScoreCounts,
): Record<AttendanceScoreCriterion, { count: number; pointsEach: number; deduction: number }> {
  const deductions = attendanceDeductions(counts);

  return {
    EXCESS_LATE: {
      count: excessLateCount(counts.lateCount),
      pointsEach: PENALTY.excessLate,
      deduction: deductions.EXCESS_LATE,
    },
    UNAUTHORIZED_ABSENCE: {
      count: counts.unauthorizedAbsenceCount,
      pointsEach: PENALTY.unauthorizedAbsence,
      deduction: deductions.UNAUTHORIZED_ABSENCE,
    },
  };
}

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
 * The whole month counts, back to its first day. The score carried a floor for a while --
 * nothing before the day it went live was scored -- and that floor is deliberately gone: a
 * month's score is now a statement about the whole month, so a reader comparing two people
 * is comparing the same number of days.
 */
export function countableDays(
  days: readonly AttendanceDay[],
  joinedOn: string | null,
): AttendanceDay[] {
  // The series answers newest first, and this reasons about "before" and "after".
  const ordered = [...days].sort((left, right) =>
    left.attendanceDate.localeCompare(right.attendanceDate),
  );

  if (joinedOn) {
    return ordered.filter((day) => day.attendanceDate >= joinedOn);
  }

  const firstEvidence = ordered.findIndex((day) => day.attendanceStatus !== 'ABSENT');

  return firstEvidence < 0 ? [] : ordered.slice(firstEvidence);
}

/**
 * The first day of a month that counts for somebody: the later of the month's first day and
 * their joining date.
 *
 * Still published on the score, and still worth publishing, though it is now the month's own
 * first day for nearly everybody: somebody who joined on the tenth is scored on the days they
 * were employed for, and the card says so rather than leaving a reader to wonder why a short
 * month reads the way it does.
 */
export function countedFrom(month: string, joinedOn: string | null): string {
  const monthStart = monthRange(month).from;

  return joinedOn && joinedOn > monthStart ? joinedOn : monthStart;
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
