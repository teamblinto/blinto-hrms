import { escapeHtml } from '../telegram/telegram.service';
import { CATCH_UP_MINUTES, toMinutes } from './due-reminders';

/** One person away today, as the summary needs them. */
export interface LeaveToday {
  employeeName: string;
  leaveTypeName: string;
  /** 1 for a whole day, 0.5 for a half day. Zero never reaches here. */
  dayFraction: number;
}

export interface DigestDueInput {
  /** Minutes since midnight, in the organisation's timezone. */
  minutesNow: number;
  /** The shift start of the policy in force today. */
  workStartTime: string;
}

/**
 * Whether today's summary is due.
 *
 * Sent at the shift start rather than at a time of its own, because that is the moment the
 * question "who is in today" is actually being asked -- and because a second configurable
 * time would be a second copy of the working day, which is the thing this codebase keeps
 * refusing to have.
 *
 * The same short catch-up window as the per-person reminders: the scheduler fires whatever
 * became due since it last looked, so a minute lost to a restart does not silently swallow
 * the day's summary. And the same reason it is short -- "who is on leave today" arriving in
 * the afternoon tells a group something it worked out hours ago.
 */
export function isLeaveDigestDue(input: DigestDueInput): boolean {
  const elapsed = input.minutesNow - toMinutes(input.workStartTime);

  return elapsed >= 0 && elapsed <= CATCH_UP_MINUTES;
}

/**
 * The one message, listing everybody away today.
 *
 * One message rather than one per person, which is the whole point of a digest: three
 * separate notifications for three colleagues is three interruptions saying one thing, and a
 * group that gets those stops reading the channel.
 *
 * Numbered, because a list of names in a chat is read at a glance and a count is the first
 * thing anybody wants from it. Sorted by name so the same day always reads the same way --
 * ordering by whatever the database returned would reshuffle the list between sends.
 *
 * Half days are marked. Somebody away for the afternoon is available in the morning, and a
 * group told only that they are "on leave" would stop trying to reach them all day.
 */
export function leaveDigestText(entries: readonly LeaveToday[], dateLabel: string): string {
  const lines = [...entries]
    .sort((left, right) => left.employeeName.localeCompare(right.employeeName))
    .map((entry, index) => {
      const half = entry.dayFraction > 0 && entry.dayFraction < 1 ? ' <i>(half day)</i>' : '';

      return `${String(index + 1)}. <b>${escapeHtml(entry.employeeName)}</b> — ${escapeHtml(entry.leaveTypeName)}${half}`;
    });

  const heading =
    entries.length === 1 ? 'On leave today' : `On leave today (${String(entries.length)})`;

  return `🌴 <b>${heading}</b> — ${escapeHtml(dateLabel)}\n${lines.join('\n')}`;
}
