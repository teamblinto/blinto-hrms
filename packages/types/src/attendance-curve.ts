import type { PersonSummary } from './auth';

/**
 * The attendance curve: each working day's status over a period, and the same days totalled
 * by week or month. One employee's on their dashboard; everybody's, by department and by
 * person, on the Attendance Reports page.
 */

/** The four periods a curve covers, each ending today. */
export const CURVE_PERIODS = ['THIS_MONTH', 'LAST_3_MONTHS', 'LAST_6_MONTHS', 'THIS_YEAR'] as const;

export type CurvePeriod = (typeof CURVE_PERIODS)[number];

/** How a curve's days are grouped: by week for this month, by month otherwise. */
export type CurveStep = 'WEEK' | 'MONTH';

/**
 * One day on the curve.
 *
 * - `ON_TIME`: in on time, the grace period included.
 * - `LATE`: in after the grace period.
 * - `ABSENT`: a working day with no clock-in, no approved leave, and no leave still waiting.
 * - `LEAVE`: approved leave, of any type.
 * - `OFF`: a weekend or a holiday -- not a working day, drawn as a gap.
 * - `PENDING`: covered by a leave request nobody has decided yet; counted once it is.
 * - `NOT_COUNTED`: before they joined, or today before the shift has ended.
 */
export type CurveDayStatus =
  'ON_TIME' | 'LATE' | 'ABSENT' | 'LEAVE' | 'OFF' | 'PENDING' | 'NOT_COUNTED';

/** The four statuses that are counted. Every other day is left out of every total. */
export const COUNTED_CURVE_STATUSES = ['ON_TIME', 'LATE', 'ABSENT', 'LEAVE'] as const;

export type CountedCurveStatus = (typeof COUNTED_CURVE_STATUSES)[number];

/** Days of each counted status. Over many people, these are person-days. */
export interface CurveCounts {
  onTime: number;
  late: number;
  absent: number;
  leave: number;
}

export interface CurveDay {
  /** `YYYY-MM-DD`. */
  date: string;
  status: CurveDayStatus;
  /** When they clocked in, on a day they did. */
  clockInAt: string | null;
  /** The leave type on a leave day, the holiday's name on a holiday. */
  note: string | null;
}

/** One bar: a week or a month, and its days totalled. */
export interface CurveBucket {
  /** `YYYY-MM` for a month; the week's first counted day, `YYYY-MM-DD`, for a week. */
  key: string;
  from: string;
  to: string;
  counts: CurveCounts;
}

/** One employee's curve. */
export interface AttendanceCurve {
  employee: PersonSummary;
  period: CurvePeriod;
  /** `YYYY-MM-DD`, inclusive. `to` is today. */
  from: string;
  to: string;
  step: CurveStep;
  /** Every calendar day of the period, oldest first, non-working days included as `OFF`. */
  days: CurveDay[];
  buckets: CurveBucket[];
  totals: CurveCounts;
}

/** What narrows the Attendance Reports page. All optional; none means everybody. */
export interface AttendanceReportFilters {
  period: CurvePeriod;
  departmentId?: string;
  teamId?: string;
  managerId?: string;
  userId?: string;
}

/** One department's attendance, for comparing departments of different sizes. */
export interface DepartmentAttendance {
  /** Null for the people in no department. */
  departmentId: string | null;
  name: string;
  employeeCount: number;
  counts: CurveCounts;
}

/** One employee's row in the report table. */
export interface EmployeeAttendanceRow {
  employee: PersonSummary;
  counts: CurveCounts;
  /** See {@link onTimeRate}. Null for somebody with no day to count. */
  onTimeRate: number | null;
}

/** The Attendance Reports page: the company, its departments, and its people. */
export interface AttendanceReport {
  period: CurvePeriod;
  from: string;
  to: string;
  step: CurveStep;
  employeeCount: number;
  /** Everybody's days added together, in person-days. */
  totals: CurveCounts;
  buckets: CurveBucket[];
  departments: DepartmentAttendance[];
  employees: EmployeeAttendanceRow[];
}

export const EMPTY_CURVE_COUNTS: CurveCounts = { onTime: 0, late: 0, absent: 0, leave: 0 };

/** Every counted day: on time, late, absent and on leave together. */
export function countedDays(counts: CurveCounts): number {
  return counts.onTime + counts.late + counts.absent + counts.leave;
}

/**
 * On-time days as a whole percentage of the days somebody was expected at work.
 *
 * Leave is not in the denominator: a week of approved holiday says nothing about
 * punctuality, and counting it would make somebody who took leave look less punctual. Null
 * when there was no day they were expected in.
 */
export function onTimeRate(counts: CurveCounts): number | null {
  const expected = counts.onTime + counts.late + counts.absent;

  return expected === 0 ? null : Math.round((counts.onTime / expected) * 100);
}

/** Adds two sets of counts. */
export function addCurveCounts(left: CurveCounts, right: CurveCounts): CurveCounts {
  return {
    onTime: left.onTime + right.onTime,
    late: left.late + right.late,
    absent: left.absent + right.absent,
    leave: left.leave + right.leave,
  };
}
