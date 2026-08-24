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
  /*
   * "Inactive", though the value stored is still `SUSPENDED`.
   *
   * The word people use for this is inactive -- an account that has been switched off --
   * while "suspended" suggests a disciplinary step that this feature is not. The persisted
   * value is left alone on purpose: renaming it would mean a migration on the PostgreSQL
   * enum and would rewrite the meaning of every historical audit entry that recorded the
   * old word.
   */
  SUSPENDED: 'Inactive',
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

/**
 * Whether a string is a bare persisted enum value rather than a sentence.
 *
 * Used where a field carries either — a notification's `body` is a date range for leave, an
 * employee code for a new joiner, and the attendance status for a clock-in — so the caller
 * can render a status as a badge and prose as prose.
 *
 * Matched by shape rather than against a list of known values, so a status the server adds
 * later is recognised without a change here. Digits and spaces are excluded deliberately:
 * that is what keeps `BLT-0004`, `27 Aug`, and `Clocked in at 09:08` from being mistaken for
 * statuses.
 */
export function isEnumToken(value: string): boolean {
  return /^[A-Z][A-Z_]*$/.test(value);
}
