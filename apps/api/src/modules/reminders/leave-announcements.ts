import { escapeHtml } from '../telegram/telegram.service';
import { toMinutes } from './due-reminders';

/**
 * How long after the shift starts the group keeps being told about leave.
 *
 * Nine hours, so a pass that runs at any point in the working day still announces somebody
 * whose leave was approved that morning. The lower bound matters more than the upper: the
 * first pass of the day is at the shift start, because "who is in today" is a question asked
 * on arrival, and an announcement at three in the morning is one nobody reads.
 *
 * The five-minute catch-up this replaces is why leave notifications went missing. A window
 * that narrow means a restart, a deploy or one slow query loses the day outright -- and
 * silently, because nobody notices a message that never came.
 */
export const ANNOUNCE_WINDOW_MINUTES = 9 * 60;

export interface AnnounceWindowInput {
  /** Minutes since midnight, in the organisation's timezone. */
  minutesNow: number;
  /** The shift start of the policy in force today. */
  workStartTime: string;
}

/** Whether now is inside the part of the day the group is told about leave. */
export function isWithinAnnounceWindow(input: AnnounceWindowInput): boolean {
  const elapsed = input.minutesNow - toMinutes(input.workStartTime);

  return elapsed >= 0 && elapsed <= ANNOUNCE_WINDOW_MINUTES;
}

/** One person's leave, on one of its days, as the message needs it. */
export interface LeaveAnnouncement {
  employeeName: string;
  leaveTypeName: string;
  /** 1 for a whole day, 0.5 for a half day. Zero never reaches here. */
  dayFraction: number;
  /** The first and last day the person is actually away. */
  firstDay: string;
  lastDay: string;
  /** Which of their days off today is, and how many there are. */
  dayNumber: number;
  totalDays: number;
}

/** `Mon, 15 Sep` and the like, read in the organisation's timezone. */
export function formatDay(
  date: string,
  timezone: string,
  options: Intl.DateTimeFormatOptions,
): string {
  // Noon UTC, so that reading the date back in any timezone lands on the same calendar day.
  // Midnight would shift to the previous day anywhere west of Greenwich.
  return new Date(`${date}T12:00:00Z`).toLocaleDateString('en-GB', {
    timeZone: timezone,
    ...options,
  });
}

/**
 * The span of somebody's leave, as short as it can be said without losing anything.
 *
 * One day is just the day. Days inside one month share the month, so a three-day leave reads
 * "15–17 Sep" rather than repeating it. A leave crossing a month names both.
 */
export function rangeLabel(firstDay: string, lastDay: string, timezone: string): string {
  const full: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short' };

  if (firstDay === lastDay) {
    return formatDay(firstDay, timezone, full);
  }

  const sameMonth =
    formatDay(firstDay, timezone, { month: 'short', year: 'numeric' }) ===
    formatDay(lastDay, timezone, { month: 'short', year: 'numeric' });

  if (sameMonth) {
    return `${formatDay(firstDay, timezone, { day: 'numeric' })}–${formatDay(lastDay, timezone, full)}`;
  }

  return `${formatDay(firstDay, timezone, full)} – ${formatDay(lastDay, timezone, full)}`;
}

/**
 * The message for everything one pass has just claimed.
 *
 * Grouped rather than one message per person, because a pass at the shift start typically
 * finds everybody away that day at once, and five separate notifications saying one thing is
 * how a channel gets muted. What the grouping does *not* do is decide what has been said:
 * that is a row per person per day, so a leave approved at eleven gets its own short message
 * in the next pass and nobody is ever listed twice.
 *
 * Every line carries the span, which is the thing a reader actually needs -- "away today" is
 * half an answer when the question is whether to wait for somebody. A multi-day leave also
 * says which day of it this is, so the third morning does not read like a fresh absence.
 *
 * Sorted by name, so two passes finding the same set would read the same way rather than in
 * whatever order the database returned.
 */
export function leaveAnnouncementText(
  entries: readonly LeaveAnnouncement[],
  today: string,
  timezone: string,
): string {
  const lines = [...entries]
    .sort((left, right) => left.employeeName.localeCompare(right.employeeName))
    .map((entry, index) => {
      const half = entry.dayFraction > 0 && entry.dayFraction < 1 ? ' <i>(half day)</i>' : '';
      const span = rangeLabel(entry.firstDay, entry.lastDay, timezone);
      const which =
        entry.totalDays > 1
          ? ` <i>(day ${String(entry.dayNumber)} of ${String(entry.totalDays)})</i>`
          : '';

      return `${String(index + 1)}. <b>${escapeHtml(entry.employeeName)}</b> — ${escapeHtml(entry.leaveTypeName)} · ${escapeHtml(span)}${which}${half}`;
    });

  const heading =
    entries.length === 1 ? 'On leave today' : `On leave today (${String(entries.length)})`;
  const dateLabel = formatDay(today, timezone, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  });

  return `🌴 <b>${heading}</b> — ${escapeHtml(dateLabel)}\n${lines.join('\n')}`;
}

/**
 * Where a date sits among the days somebody is actually away.
 *
 * Counted over the days with a positive fraction rather than over the calendar span, so a
 * Friday-to-Monday leave reads "day 2 of 2" on the Monday instead of "day 4 of 4" -- the
 * weekend is not leave, and saying it is would inflate every absence that crosses one.
 *
 * Returns null for a date that is not one of them, which is the caller's signal that there is
 * nothing to announce.
 */
export function positionAmong(
  days: readonly { leaveDate: string; dayFraction: number }[],
  date: string,
): { dayNumber: number; totalDays: number; firstDay: string; lastDay: string } | null {
  const taken = days
    .filter((day) => day.dayFraction > 0)
    .map((day) => day.leaveDate)
    .sort();
  const index = taken.indexOf(date);

  if (index < 0 || taken.length === 0) {
    return null;
  }

  return {
    dayNumber: index + 1,
    totalDays: taken.length,
    firstDay: taken[0] ?? date,
    lastDay: taken.at(-1) ?? date,
  };
}
