import type { Half, IsoDate } from '@repo/types';

import { eachDay, type HolidayLookup, isOff } from '../time';
import { type DayRecord, isLate } from './day-record';

export interface ScoreParts {
  ok: number;
  late: number;
  none: number;
  scored: number;
  /** round(ok / scored × 100); 100 when nothing is scored. */
  score: number;
}

/** Attendance score (home.js:42-46, SPEC §7.6.1). */
export function attendanceScore(days: readonly DayRecord[], today: IsoDate): ScoreParts {
  const scored = days.filter(
    (d) =>
      d.status !== 'leave' &&
      d.result !== 'NOT_EMPLOYED' &&
      !(d.date === today && d.clockIn === null),
  );
  const ok = scored.filter((d) => d.status === 'ok').length;
  const late = scored.filter((d) => isLate(d.status)).length;

  return {
    ok,
    late,
    none: scored.length - ok - late,
    scored: scored.length,
    score: scored.length ? Math.round((ok / scored.length) * 100) : 100,
  };
}

/** My Attendance KPIs (attendance.js:33-36) and the overview counts (attendance.js:48-56). */
export function monthKpis(days: readonly DayRecord[], today: IsoDate) {
  const withIn = days.filter((d) => d.clockIn !== null);
  const full = withIn.filter(
    (d) => !d.live && d.result !== 'HALF_DAY_LEAVE' && d.workedMinutes !== null,
  );
  const score = attendanceScore(days, today);

  return {
    onTimeDays: withIn.filter((d) => d.status === 'ok').length,
    daysWithClockIn: withIn.length,
    avgFullDayMinutes: full.length
      ? Math.round(full.reduce((n, d) => n + (d.workedMinutes ?? 0), 0) / full.length)
      : 0,
    lateCount: days.filter((d) => isLate(d.status)).length,
    scored: score.scored,
    scoredOk: score.ok,
    scoredLate: score.late,
  };
}

/** "Late allowances" KPI value (attendance.js:35). */
export const lateAllowanceText = (late: number, limit: number): string =>
  late > limit ? `${String(late)} late days` : `${String(late)} of ${String(limit)} used`;

/** Approved leave working days inside [start, end]; a half day counts 0.5 (attendance.js:51). */
export function leaveDaysIn(
  leaves: readonly { from: IsoDate; to: IsoDate; half: Half | null }[],
  start: IsoDate,
  end: IsoDate,
  holidays: HolidayLookup,
): number {
  return leaves
    .filter((r) => r.from <= end && r.to >= start)
    .reduce(
      (n, r) =>
        n +
        (r.half
          ? r.from >= start && r.from <= end && !isOff(r.from, holidays)
            ? 0.5
            : 0
          : eachDay(r.from > start ? r.from : start, r.to < end ? r.to : end).filter(
              (d) => !isOff(d, holidays),
            ).length),
      0,
    );
}

/** Values of the frozen integration `AttendanceScore` (SPEC §4.10). `days` = the counted days. */
export function integrationCounts(
  days: readonly DayRecord[],
  today: IsoDate,
  freeLateAllowance: number,
) {
  const lateCount = days.filter((d) => isLate(d.status)).length;

  return {
    score: attendanceScore(days, today).score,
    lateCount,
    excessLateCount: Math.max(0, lateCount - freeLateAllowance),
    unauthorizedAbsenceCount: days.filter((d) => d.result === 'NOT_CLOCKED_IN' && d.date < today)
      .length,
  };
}
