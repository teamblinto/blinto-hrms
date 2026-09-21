import type { AttendanceDay, UnauthorizedAbsence } from '@repo/types';

import { datesBetween } from '../../common/time/business-date';
import { AttendanceStatus } from '../../database/enums';

export interface AttendanceSeriesInput {
  from: string;
  to: string;
  /** The organisation's business date today. Nothing after it is judged at all. */
  today: string;
  /** What was actually recorded, in any order. */
  records: readonly AttendanceDay[];
  /** Holiday name by date, for the dates in range that are one. */
  holidays: ReadonlyMap<string, string>;
  /** Leave type name by date, for the dates this person had approved leave on. */
  leave: ReadonlyMap<string, string>;
  /** Whether the policy in force on a date calls it a working day. */
  isWorkingDay: (date: string) => boolean;
  /**
   * Days the employee's manager marked as unauthorised absences.
   *
   * Attached to whichever day the date turns out to be, a record or a gap: a manager may
   * mark a day somebody clocked in for five minutes on, and that is their call.
   */
  markedAbsences?: ReadonlyMap<string, UnauthorizedAbsence>;
  /**
   * Dates covered by a leave request that was filed but not granted: still waiting, or
   * refused. An absence on one of these was asked for, and does not count on its own.
   */
  requestedLeaveDates?: ReadonlySet<string>;
  /**
   * The first day the score counts. A gap before it is still an absence in the history, but
   * not an unauthorised one: the day was lived before anybody was told it would be scored.
   */
  scoredFrom?: string;
}

/**
 * Every day in a range that has something to say about attendance, newest first.
 *
 * `attendance_records` holds a row only for a day somebody clocked in on, so read back
 * directly it answers "when did they come in" and stays silent on the question a history is
 * usually opened for -- which days they did not. Filling the series is what makes an absence
 * a line in the table rather than a gap the reader has to notice, and it is done here, once,
 * for the screen and the CSV export alike, so the two can never disagree about a day.
 *
 * The rules, in the order they are asked:
 *
 * - **A record wins.** Whatever the calendar said, the person was here, and the classification
 *   frozen on the row at the time is the truth of that day.
 * - **Today and the future are not judged.** A day that has not ended cannot be an absence,
 *   and a day that has not begun is not attendance at all.
 * - **A non-working day is skipped**, not marked. Saturdays are not absences, and listing them
 *   would bury the days that matter under a weekly pair of grey rows.
 * - **A holiday is a holiday**, named, so a Monday with no record reads as the reason rather
 *   than as somebody not turning up.
 * - **Approved leave is leave**, with the type, for the same reason.
 * - **Anything left is an absence** -- a working day, in the past, with nothing recorded and
 *   nothing to excuse it. It is an *unauthorised* one, and costs twenty points, when no leave
 *   request covers the day at all: the person was expected, asked for nothing, and did not
 *   come. A gap under a request still waiting or refused is not charged here -- the leave
 *   score charges a refusal taken anyway -- unless the manager marked it. The day carries
 *   which.
 */
export function fillAttendanceSeries(input: AttendanceSeriesInput): AttendanceDay[] {
  const byDate = new Map(input.records.map((record) => [record.attendanceDate, record]));
  const series: AttendanceDay[] = [];

  /**
   * Why a day is an unauthorised absence, if it is.
   *
   * The manager's mark wins when both apply, because it carries a name and a note. A day
   * counts on its own only when nothing was recorded and no leave was asked for over it:
   * somebody who came in was not absent, and somebody who asked -- and is waiting, or was
   * refused -- is answered by the request, not by this.
   */
  const unauthorised = (date: string, recorded: boolean): UnauthorizedAbsence | null => {
    if (input.scoredFrom !== undefined && date < input.scoredFrom) {
      return null;
    }

    const marked = input.markedAbsences?.get(date);

    if (marked) {
      return marked;
    }

    if (!recorded && !input.requestedLeaveDates?.has(date)) {
      return { source: 'NO_REQUEST', markedBy: null, note: null };
    }

    return null;
  };

  for (const date of datesBetween(input.from, input.to)) {
    const recorded = byDate.get(date);

    if (recorded) {
      series.push({ ...recorded, unauthorizedAbsence: unauthorised(date, true) });
      continue;
    }

    if (date >= input.today || !input.isWorkingDay(date)) {
      continue;
    }

    const holiday = input.holidays.get(date);

    if (holiday !== undefined) {
      series.push(synthesised(date, AttendanceStatus.HOLIDAY, holiday));
      continue;
    }

    const leave = input.leave.get(date);

    if (leave !== undefined) {
      series.push(synthesised(date, AttendanceStatus.ON_LEAVE, leave));
      continue;
    }

    series.push({
      ...synthesised(date, AttendanceStatus.ABSENT, null),
      unauthorizedAbsence: unauthorised(date, false),
    });
  }

  // Newest first, which is how `history` has always answered and how a person reads one.
  return series.reverse();
}

/**
 * A day with nothing recorded, stated rather than omitted.
 *
 * The id is deterministic and cannot collide with a real row's UUID, which is what lets a
 * client key a list by it. `note` carries the explanation -- the holiday's name, the leave
 * type -- because it is the one free-text slot on the shape, and an explanation is exactly
 * what an HR note on a corrected day is too.
 */
function synthesised(date: string, status: AttendanceStatus, note: string | null): AttendanceDay {
  return {
    id: `${status.toLowerCase()}-${date}`,
    attendanceDate: date,
    firstClockInAt: null,
    lastClockOutAt: null,
    attendanceStatus: status,
    totalWorkSeconds: 0,
    requiresReview: false,
    note,
    unauthorizedAbsence: null,
  };
}
