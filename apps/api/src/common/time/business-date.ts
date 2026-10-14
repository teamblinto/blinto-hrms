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
 * The instant a business date and clock time name in a timezone: `2026-10-14`, `09:15`,
 * `Asia/Dhaka` is 03:15 UTC that day.
 *
 * Found by taking the wall time as if it were UTC and correcting by the zone's offset at
 * that guess -- twice, so a guess that landed on the far side of a daylight-saving change
 * settles on the right offset.
 */
export function instantAt(date: string, time: string, timezone: string): Date {
  const [year = 1970, month = 1, day = 1] = date.split('-').map(Number);
  const [hour = 0, minute = 0] = time.split(':').map(Number);
  const wall = Date.UTC(year, month - 1, day, hour, minute);
  let guess = wall;

  for (let pass = 0; pass < 2; pass += 1) {
    guess = wall - zoneOffset(timezone, new Date(guess));
  }

  return new Date(guess);
}

/** How far a timezone's clock is ahead of UTC at an instant, in milliseconds. */
function zoneOffset(timezone: string, at: Date): number {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone: timezone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    })
      .formatToParts(at)
      .map((part) => [part.type, part.value]),
  );
  const asIfUtc = Date.UTC(
    Number(parts.year),
    Number(parts.month) - 1,
    Number(parts.day),
    Number(parts.hour),
    Number(parts.minute),
    Number(parts.second),
  );

  return asIfUtc - Math.floor(at.getTime() / 1000) * 1000;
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

/**
 * Shifts a business date by whole months, clamping to the end of the target month.
 *
 * 31 January plus one month is 28 February, not 3 March. The naive form -- setting the month
 * and letting the runtime roll the overflow forward -- is what produces the 3rd, and it turns
 * a probation that should end at the end of a month into one that ends a few days into the
 * next.
 *
 * Used to derive the end of a probation, internship, or contract from the duration HR typed,
 * so the end date and the duration can never disagree.
 */
export function addMonths(date: string, months: number): string {
  const year = Number(date.slice(0, 4));
  const month = Number(date.slice(5, 7));
  const day = Number(date.slice(8, 10));

  const target = new Date(Date.UTC(year, month - 1 + months, 1, 12));
  // Day 0 of the following month is the last day of the target month.
  const lastDayOfTarget = new Date(
    Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0, 12),
  ).getUTCDate();

  return new Date(
    Date.UTC(target.getUTCFullYear(), target.getUTCMonth(), Math.min(day, lastDayOfTarget), 12),
  )
    .toISOString()
    .slice(0, 10);
}

/**
 * The last day of a probation, internship, or contract, from a duration in months.
 *
 * Three months from 1 April ends on 30 June, not 1 July: the period runs up to the day
 * before the same date recurs. Null when there is nothing to compute from, which is the
 * ordinary case for permanent staff.
 *
 * Derived rather than entered, because a duration and an end date typed separately can
 * disagree, and the one somebody reads is then a coin toss.
 */
export function employmentPeriodEnd(joinedOn: string | null, months: number | null): string | null {
  if (!joinedOn || months === null || months <= 0) {
    return null;
  }

  return addDays(addMonths(joinedOn, months), -1);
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
 * Compares a `HH:MM(:SS)` clock time against a policy threshold, to the minute.
 *
 * Negative when `time` falls in an earlier minute, zero when in the same one, positive when
 * in a later one -- and the result is itself a count of minutes, so a positive answer is how
 * many minutes past the threshold the time is.
 *
 * Seconds are dropped from both sides rather than compared, because a threshold names a
 * minute and not an instant. "Last arrival 08:30" means the whole of 08:30 is on time and
 * grace begins at 08:31; "late after 08:45" means 08:45 is still inside the grace period and
 * lateness starts at 08:46. Comparing to the second contradicted both: an arrival at 08:30:14
 * was fourteen seconds past its own threshold, so somebody who clocked in during the very
 * minute HR had written down was recorded as having missed it.
 *
 * Truncating is what makes the thresholds inclusive of the minute they name, which is how
 * anybody reading a clock understands them -- a wall clock showing 08:45 does not say
 * whether thirty seconds have passed, and nobody arriving then believes they are late.
 *
 * Both sides are normalised first, because a policy stores `08:30:00` while a formatter may
 * produce `08:30`.
 */
export function compareClockMinute(time: string, threshold: string): number {
  return toMinutes(time) - toMinutes(threshold);
}

function toMinutes(value: string): number {
  const [hours = '0', minutes = '0'] = value.split(':');

  return Number(hours) * 60 + Number(minutes);
}
