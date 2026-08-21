/**
 * Date arithmetic anchored to the organisation's timezone.
 *
 * Every timestamp is stored in UTC, but "today", "this leave year", and "which weekday"
 * are business questions that must be answered in local terms: a clock-in at 00:30 in
 * Dhaka is 18:30 UTC the previous day, and putting it on the wrong business date would
 * silently move someone's attendance.
 *
 * Implemented with `Intl` rather than a date library so there is one dependency-free
 * place where the timezone is applied, and no chance of a second, subtly different
 * conversion appearing elsewhere.
 */

/** ISO weekday numbers, matching `attendance_policy_versions.working_days`. */
export const ISO_WEEKDAY = {
  MONDAY: 1,
  TUESDAY: 2,
  WEDNESDAY: 3,
  THURSDAY: 4,
  FRIDAY: 5,
  SATURDAY: 6,
  SUNDAY: 7,
} as const;

const MILLISECONDS_PER_DAY = 86_400_000;

/** `YYYY-MM-DD` for an instant, as seen in the given timezone. */
export function businessDate(timezone: string, at: Date = new Date()): string {
  // `en-CA` formats as YYYY-MM-DD, which is exactly the shape PostgreSQL `date` wants.
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(at);
}

/** `HH:MM:SS` for an instant, as seen in the given timezone. */
export function businessTime(timezone: string, at: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: timezone,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(at);
}

/**
 * ISO weekday for a `YYYY-MM-DD` business date, 1 = Monday through 7 = Sunday.
 *
 * The date is read at midday UTC so that neither end of any timezone offset can push it
 * onto a neighbouring day.
 */
export function isoWeekday(date: string): number {
  const day = new Date(`${date}T12:00:00Z`).getUTCDay();

  return day === 0 ? ISO_WEEKDAY.SUNDAY : day;
}

/** Every `YYYY-MM-DD` from `start` to `end` inclusive. */
export function datesBetween(start: string, end: string): string[] {
  const dates: string[] = [];
  let cursor = Date.parse(`${start}T12:00:00Z`);
  const last = Date.parse(`${end}T12:00:00Z`);

  while (cursor <= last) {
    dates.push(new Date(cursor).toISOString().slice(0, 10));
    cursor += MILLISECONDS_PER_DAY;
  }

  return dates;
}

/** Shifts a business date by whole days, forwards or backwards. */
export function addDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T12:00:00Z`) + days * MILLISECONDS_PER_DAY)
    .toISOString()
    .slice(0, 10);
}

/** Calendar year of a business date. */
export function yearOf(date: string): number {
  return Number(date.slice(0, 4));
}

/**
 * The leave year a date falls in.
 *
 * With a January start this is simply the calendar year. A later start month makes the
 * year the one it began in, so 2026-02-01 under an April start belongs to leave year
 * 2025.
 */
export function leaveYearOf(date: string, startMonth: number): number {
  const year = yearOf(date);
  const month = Number(date.slice(5, 7));

  return month >= startMonth ? year : year - 1;
}

/**
 * Compares a `HH:MM(:SS)` clock time against a policy threshold.
 *
 * Returns a negative number when `time` is earlier, zero when equal, positive when
 * later. Both are normalised to seconds first, because a policy stores `08:30:00` while
 * a formatter may produce `08:30`.
 */
export function compareClockTime(time: string, threshold: string): number {
  return toSeconds(time) - toSeconds(threshold);
}

function toSeconds(value: string): number {
  const [hours = '0', minutes = '0', seconds = '0'] = value.split(':');

  return Number(hours) * 3600 + Number(minutes) * 60 + Number(seconds);
}
