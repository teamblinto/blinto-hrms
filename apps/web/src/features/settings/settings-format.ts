/** Formatting and week-shape helpers shared by the settings sections. */

/**
 * `13:00:00` → `1:00 pm`.
 *
 * The API returns PostgreSQL `time` values, which carry seconds nobody set and nobody wants
 * to read. Twelve-hour with a meridiem because that is how the rest of the interface states
 * a time of day, and a shift screen that said `13:00` while the dashboard said `1:00 pm`
 * would read as two different systems.
 */
export function formatClock(time: string): string {
  const [hours = '0', minutes = '00'] = time.split(':');
  const hour = Number(hours);
  const meridiem = hour < 12 ? 'am' : 'pm';
  const display = hour % 12 === 0 ? 12 : hour % 12;

  return `${String(display)}:${minutes} ${meridiem}`;
}

/** `13:00:00` → `13:00`, which is what `<input type="time">` accepts. */
export function toTimeInput(time: string): string {
  return time.slice(0, 5);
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
