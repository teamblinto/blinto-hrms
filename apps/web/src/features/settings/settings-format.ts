/** Formatting and week-shape helpers shared by the settings sections. */
import { formatClockTime } from '@/lib/format';

/**
 * `13:00:00` → `1:00 pm`.
 *
 * Re-exported rather than reimplemented. The API returns PostgreSQL `time` values, which
 * carry seconds nobody set and nobody wants to read, and a shift screen that said `13:00`
 * while the dashboard said `1:00 pm` would read as two different systems -- which is what
 * happened while each screen carried its own copy of this.
 */
export const formatClock = formatClockTime;

/** `13:00:00` → `13:00`, which is what `<input type="time">` accepts. */
export function toTimeInput(time: string): string {
  return time.slice(0, 5);
}

/**
 * The minute after a threshold: where the band beyond it begins.
 *
 * Each arrival threshold includes the minute it names -- last arrival 08:30 means 08:30 is
 * still on time -- so the next band starts at 08:31, not at 08:30. Writing the bands as
 * `08:30 – 08:45` claimed 08:30 for two of them at once and made the on-time minute look like
 * the first minute of the grace period, which is the opposite of what it is.
 *
 * Wraps at midnight, so the arithmetic cannot produce a 24th hour on a policy that runs late.
 */
export function minuteAfter(time: string): string {
  const [hours = '0', minutes = '0'] = time.split(':');
  const total = (Number(hours) * 60 + Number(minutes) + 1) % 1440;
  const pad = (value: number): string => String(value).padStart(2, '0');

  return `${pad(Math.floor(total / 60))}:${pad(total % 60)}`;
}

/** Whether two `HH:MM(:SS)` clock times name the same minute. */
export function sameMinute(left: string, right: string): boolean {
  return toTimeInput(left) === toTimeInput(right);
}

/** ISO weekday numbers in the order a week is read, Monday first. */
export const WEEKDAYS: readonly { iso: number; label: string; short: string }[] = [
  { iso: 1, label: 'Monday', short: 'Mon' },
  { iso: 2, label: 'Tuesday', short: 'Tue' },
  { iso: 3, label: 'Wednesday', short: 'Wed' },
  { iso: 4, label: 'Thursday', short: 'Thu' },
  { iso: 5, label: 'Friday', short: 'Fri' },
  { iso: 6, label: 'Saturday', short: 'Sat' },
  { iso: 7, label: 'Sunday', short: 'Sun' },
];

/**
 * Names the weekend in prose, given the working days.
 *
 * Worth spelling out. `[7, 1, 2, 3, 4]` is correct and unreadable, and the thing HR is
 * actually deciding is "which days are the weekend" — so the screen says that back to them
 * in the words they were thinking in.
 */
export function describeWeekend(workingDays: readonly number[]): string {
  const off = WEEKDAYS.filter((day) => !workingDays.includes(day.iso));

  if (off.length === 0) {
    return 'No weekly day off';
  }

  return off.map((day) => day.label).join(' and ');
}
