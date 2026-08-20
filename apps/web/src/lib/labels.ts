/**
 * Turning persisted enum values into text a person reads.
 *
 * The API speaks `SCREAMING_SNAKE_CASE` because that is what the database column holds, and
 * those values are stable contract — renaming one is a migration. So the translation to
 * "Leave", "On time", "Arrived late" happens here, once, on the way to the screen. Printing
 * the raw value is the single most common way an internal tool looks unfinished.
 *
 * Sentence case rather than Title Case: "Arrived late", not "Arrived Late". Interface text
 * is not a headline, and capitalising every word makes a status column look shouty.
 */

/**
 * Values whose plain-English form is not simply their letters lower-cased.
 *
 * Acronyms have to survive (`HR`, not `Hr`), and a few readings are better than a literal
 * transliteration — `BUFFER` is meaningless to an employee, whereas "Just late" says what
 * the grace period actually meant for them.
 */
const OVERRIDES: Record<string, string> = {
  ADMIN: 'Admin',
  HR: 'HR',
  EMPLOYEE: 'Employee',

  ON_TIME: 'On time',
  BUFFER: 'Within grace',
  LATE: 'Late',
  ABSENT: 'Absent',
  ON_LEAVE: 'On leave',
  HOLIDAY: 'Holiday',

  PENDING: 'Pending',
  ACTIVE: 'Active',
  SUSPENDED: 'Suspended',
  APPROVED: 'Approved',
  REJECTED: 'Rejected',
  CANCELLED: 'Cancelled',
  DRAFT: 'Draft',

  REGULAR: 'Regular',
  EMERGENCY: 'Emergency',

  LEAVE: 'Leave',
  ANNOUNCEMENT: 'Announcement',
  CALENDAR: 'Calendar',
  ATTENDANCE: 'Attendance',
  WORKFORCE: 'Workforce',
};

/**
 * `LEAVE` → `Leave`, `ARRIVED_LATE` → `Arrived late`.
 *
 * Falls through to the mechanical conversion for anything not listed above, so a value the
 * server adds later still renders readably instead of shouting — a new notification type
 * should never require a front-end change just to be legible.
 */
export function humanizeEnum(value: string): string {
  const known = OVERRIDES[value];

  if (known) {
    return known;
  }

  const words = value.toLowerCase().split('_');
  const [first = '', ...rest] = words;

  return [first.charAt(0).toUpperCase() + first.slice(1), ...rest].join(' ');
}
