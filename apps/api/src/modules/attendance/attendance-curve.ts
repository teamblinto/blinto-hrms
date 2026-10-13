import {
  type AttendanceDay,
  type CurveBucket,
  type CurveCounts,
  type CurveDay,
  type CurveDayStatus,
  type CurvePeriod,
  type CurveStep,
  EMPTY_CURVE_COUNTS,
} from '@repo/types';

import { addDays, datesBetween, isoWeekday } from '../../common/time/business-date';

/** The first and last day of a period ending today, and how its days are grouped. */
export function curveRange(
  period: CurvePeriod,
  today: string,
): { from: string; to: string; step: CurveStep } {
  const [year = 1970, month = 1] = today.split('-').map(Number);

  /** The first of the month `back` months before this one. */
  const monthStart = (back: number): string => {
    const index = year * 12 + (month - 1) - back;
    const y = Math.floor(index / 12);
    const m = (index % 12) + 1;

    return `${String(y)}-${String(m).padStart(2, '0')}-01`;
  };

  switch (period) {
    case 'THIS_MONTH':
      return { from: monthStart(0), to: today, step: 'WEEK' };
    case 'LAST_3_MONTHS':
      // This month and the two before it: in October, August to today.
      return { from: monthStart(2), to: today, step: 'MONTH' };
    case 'LAST_6_MONTHS':
      return { from: monthStart(5), to: today, step: 'MONTH' };
    case 'THIS_YEAR':
      return { from: `${String(year)}-01-01`, to: today, step: 'MONTH' };
  }
}

export interface CurveDaysInput {
  from: string;
  to: string;
  today: string;
  /** Whether today's shift has ended, which is when today starts to count. */
  todayCounts: boolean;
  /**
   * The person's filled series for the range -- `AttendanceService.history` -- through today
   * when `todayCounts`, so a day not clocked in reads as absent once the shift is over.
   */
  series: readonly AttendanceDay[];
  /** Days under a leave request still waiting for a decision. */
  pendingLeaveDates: ReadonlySet<string>;
  /**
   * The first day that counts for this person -- their joining date, or the first day with
   * any evidence they worked here -- or null when no day does.
   */
  countableFrom: string | null;
}

/**
 * Every calendar day of the range, classified for the curve.
 *
 * Built on the same filled series the attendance score reads, so the curve and the score
 * can never disagree about whether a day was an absence. What it adds is what a curve needs
 * and a score does not: the weekends between working days, as gaps; today, but only after
 * the shift has ended, so nobody reads as absent at ten in the morning; and leave still
 * waiting for a decision, set aside rather than charged as an absence it may not be.
 */
export function curveDays(input: CurveDaysInput): CurveDay[] {
  const byDate = new Map(input.series.map((day) => [day.attendanceDate, day]));

  return datesBetween(input.from, input.to).map((date): CurveDay => {
    const day = byDate.get(date);
    const clockInAt = day?.firstClockInAt ?? null;
    const note = day?.note ?? null;
    const counted =
      input.countableFrom !== null &&
      date >= input.countableFrom &&
      (date !== input.today || input.todayCounts);

    if (!counted) {
      return { date, status: 'NOT_COUNTED', clockInAt, note };
    }

    return { date, status: statusOf(day, input.pendingLeaveDates.has(date)), clockInAt, note };
  });
}

function statusOf(day: AttendanceDay | undefined, pendingLeave: boolean): CurveDayStatus {
  // Not in the series: a day the working week does not include.
  if (!day) {
    return 'OFF';
  }

  switch (day.attendanceStatus) {
    case 'ON_TIME':
    case 'BUFFER':
      // Inside the grace period is on time, as agreed: only past it is late.
      return 'ON_TIME';
    case 'LATE':
      return 'LATE';
    case 'ON_LEAVE':
      return 'LEAVE';
    case 'HOLIDAY':
      return 'OFF';
    case 'ABSENT':
      // Nobody came in, but a request for the day is waiting: it may yet be leave. A manager
      // who marked the day has already answered that, and so has a clock-in.
      return pendingLeave && !day.firstClockInAt && day.unauthorizedAbsence?.source !== 'MANAGER'
        ? 'PENDING'
        : 'ABSENT';
    default:
      // A record with no classification yet -- a day still being worked out.
      return 'NOT_COUNTED';
  }
}

/** The counts of a run of days. Statuses that are not counted add nothing. */
export function countCurveDays(days: readonly CurveDay[]): CurveCounts {
  const counts = { ...EMPTY_CURVE_COUNTS };

  for (const day of days) {
    if (day.status === 'ON_TIME') counts.onTime += 1;
    else if (day.status === 'LATE') counts.late += 1;
    else if (day.status === 'ABSENT') counts.absent += 1;
    else if (day.status === 'LEAVE') counts.leave += 1;
  }

  return counts;
}

/**
 * The range cut into bars: calendar months, or weeks starting on Monday.
 *
 * A week straddling the first of the month starts on the first, so this month's first bar
 * is only the days of this month. Every bar is present, empty or not, so the chart's axis
 * does not skip a week nobody worked.
 */
export function curveBuckets(
  from: string,
  to: string,
  step: CurveStep,
): { key: string; from: string; to: string }[] {
  const buckets: { key: string; from: string; to: string }[] = [];
  let start = from;

  while (start <= to) {
    let end: string;

    if (step === 'MONTH') {
      const [year = 1970, month = 1] = start.split('-').map(Number);
      const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
      end = `${start.slice(0, 7)}-${String(last).padStart(2, '0')}`;
    } else {
      // To the Sunday of this week.
      end = addDays(start, 7 - isoWeekday(start));
    }

    if (end > to) {
      end = to;
    }

    buckets.push({ key: step === 'MONTH' ? start.slice(0, 7) : start, from: start, to: end });
    start = addDays(end, 1);
  }

  return buckets;
}

/** Days totalled into the range's bars. */
export function bucketCurveDays(
  days: readonly CurveDay[],
  from: string,
  to: string,
  step: CurveStep,
): CurveBucket[] {
  return curveBuckets(from, to, step).map((bucket) => ({
    ...bucket,
    counts: countCurveDays(days.filter((day) => day.date >= bucket.from && day.date <= bucket.to)),
  }));
}
