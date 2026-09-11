import type { AttendanceDay, AttendanceStatus } from '@repo/types';

/** The windows the page offers. Numbers are "the last N days"; `custom` is two dates. */
export type RangePreset = '5' | '7' | '15' | '30' | 'custom';

export interface DateRange {
  from: string;
  to: string;
}

/** The three classifications that mean somebody came in. */
export const PRESENT_STATUSES: ReadonlySet<AttendanceStatus> = new Set([
  'ON_TIME',
  'BUFFER',
  'LATE',
]);

/**
 * `YYYY-MM-DD` in the reader's own timezone.
 *
 * Local parts rather than `toISOString`, which reports UTC: east of Greenwich an evening
 * "today" would be tomorrow, and the window would start a day late.
 */
export function isoDay(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');

  return `${String(date.getFullYear())}-${month}-${day}`;
}

function shiftDays(iso: string, days: number): string {
  const [year = 0, month = 1, day = 1] = iso.split('-').map(Number);

  return isoDay(new Date(year, month - 1, day + days));
}

/**
 * The dates a preset stands for, or null when a custom range is not yet complete.
 *
 * "Last 7 days" ends today and starts six days earlier, so it is seven calendar days
 * including the one being lived. A custom range is only a range once both ends are given
 * and in order; until then the caller shows a prompt rather than a guess.
 */
export function rangeFor(
  preset: RangePreset,
  customFrom: string,
  customTo: string,
  today: string,
): DateRange | null {
  if (preset === 'custom') {
    return customFrom && customTo && customFrom <= customTo
      ? { from: customFrom, to: customTo }
      : null;
  }

  const days = Number(preset);
  // An unknown preset reads as the default week rather than as an error worth showing.
  const span = Number.isInteger(days) && days > 0 ? days : 7;

  return { from: shiftDays(today, -(span - 1)), to: today };
}

export interface StatusCounts {
  /** Came in: on time, within grace, or late. */
  present: number;
  byStatus: Record<AttendanceStatus, number>;
}

/** How many days of each kind a series holds, for the chips above the table. */
export function countByStatus(days: readonly AttendanceDay[]): StatusCounts {
  const byStatus: Record<AttendanceStatus, number> = {
    ABSENT: 0,
    BUFFER: 0,
    HOLIDAY: 0,
    LATE: 0,
    ON_LEAVE: 0,
    ON_TIME: 0,
  };

  for (const day of days) {
    if (day.attendanceStatus) {
      byStatus[day.attendanceStatus] += 1;
    }
  }

  return {
    present: byStatus.ON_TIME + byStatus.BUFFER + byStatus.LATE,
    byStatus,
  };
}
