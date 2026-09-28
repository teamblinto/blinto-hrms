import type { AttendanceStatus } from '@repo/types';

/**
 * One day of one person's attendance, already resolved for the spreadsheet.
 *
 * The times arrive as `HH:MM` in the office's own timezone rather than as instants, and that
 * is the point rather than a convenience. A full ISO timestamp is twenty-four characters that
 * Excel reads as a date-time and then cannot fit in a default column, which is where the row
 * of `#####` comes from -- the value is there, the column is too narrow to show it. Five
 * characters fit anywhere.
 */
export interface SummaryDay {
  /** `YYYY-MM-DD`. Short enough to display whether or not Excel converts it. */
  date: string;
  firstClockIn: string | null;
  lastClockOut: string | null;
  status: AttendanceStatus | null;
  /** The score for the month this day belongs to, or null where there is none to report. */
  score: number | null;
}

export interface SummaryEmployee {
  employeeName: string;
  days: SummaryDay[];
}

export const SUMMARY_HEADERS = [
  'Date',
  'Employee',
  'First Clock In',
  'Last Clock Out',
  'Late',
  'In Time',
  'On Leave',
  'Attendance Score',
] as const;

/** Empty cells to the width of the sheet, so no row is ragged. */
function padded(cells: (string | number | null)[]): (string | number | null)[] {
  return [...cells, ...Array.from({ length: SUMMARY_HEADERS.length - cells.length }, () => '')];
}

/** After the cut-off in the policy that was in force on the day. */
export function isLate(status: AttendanceStatus | null): boolean {
  return status === 'LATE';
}

/**
 * On or before it.
 *
 * `BUFFER` counts as in time, not as its own third answer: it is the band between the
 * on-time mark and the one lateness is counted from -- an arrival at 08:40 where the policy
 * grants until 08:45 -- and every other reader of these records already treats it that way.
 */
export function isInTime(status: AttendanceStatus | null): boolean {
  return status === 'ON_TIME' || status === 'BUFFER';
}

export function isOnLeave(status: AttendanceStatus | null): boolean {
  return status === 'ON_LEAVE';
}

export interface DayTally {
  late: number;
  inTime: number;
  onLeave: number;
  /** Expected and not there: no clock-in, no leave, and not a holiday. */
  absent: number;
}

export function tally(days: readonly SummaryDay[]): DayTally {
  return {
    late: days.filter((day) => isLate(day.status)).length,
    inTime: days.filter((day) => isInTime(day.status)).length,
    onLeave: days.filter((day) => isOnLeave(day.status)).length,
    absent: days.filter((day) => day.status === 'ABSENT').length,
  };
}

/** `Yes` or `No`, because a spreadsheet column of booleans is read by a person. */
function yesNo(value: boolean): string {
  return value ? 'Yes' : 'No';
}

/**
 * The whole sheet: every day, then the totals that answer the question people open this for.
 *
 * The summary sits at the foot rather than the head so the dates run from the first row and
 * a reader scrolling down arrives at the totals having seen what they are made of. It is
 * separated by a blank line and its own heading, which is what stops a spreadsheet reading
 * it as four more days.
 */
export function buildSummaryRows(
  employees: readonly SummaryEmployee[],
): (string | number | null)[][] {
  const rows: (string | number | null)[][] = [];

  for (const employee of employees) {
    for (const day of employee.days) {
      rows.push([
        day.date,
        employee.employeeName,
        day.firstClockIn ?? '',
        day.lastClockOut ?? '',
        yesNo(isLate(day.status)),
        yesNo(isInTime(day.status)),
        yesNo(isOnLeave(day.status)),
        day.score ?? '',
      ]);
    }
  }

  rows.push(padded([]));
  rows.push(padded(['Summary']));
  rows.push([
    'Employee',
    'Days Late',
    'Days In Time',
    'Days On Leave',
    'Days Absent',
    'Days Recorded',
    'Attendance Score',
    '',
  ]);

  for (const employee of employees) {
    const counts = tally(employee.days);
    // The score is the month's, so it is the same on every row; the last day in the range
    // carries the most recent month, which is the one a reader means by "their score".
    const score = employee.days.at(-1)?.score ?? '';

    rows.push([
      employee.employeeName,
      counts.late,
      counts.inTime,
      counts.onLeave,
      counts.absent,
      employee.days.length,
      score,
      '',
    ]);
  }

  return rows;
}
