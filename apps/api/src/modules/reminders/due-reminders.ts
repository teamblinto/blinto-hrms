import type { PresenceState } from '@repo/types';

import { ReminderKind } from '../../database/enums';

/**
 * How late a reminder may still be sent.
 *
 * The scheduler runs every minute and fires whatever became due since it last looked, rather
 * than matching the current minute exactly. Exact matching sounds tidier and quietly loses a
 * day's reminders whenever a minute is missed -- a restart, a deploy, a slow query, a host
 * that suspends -- and the loss is invisible, because nobody notices a message that never
 * came.
 *
 * Short on purpose. A "your shift is starting" that arrives forty minutes late is worse than
 * none: it is wrong, and it teaches people to ignore the channel.
 */
export const CATCH_UP_MINUTES = 5;

export interface DueRemindersInput {
  /** Minutes since midnight, in the organisation's timezone. */
  minutesNow: number;
  /** ISO weekday of the business date, 1 = Monday. */
  weekday: number;
  /** The weekdays this person's policy works. */
  workingDays: readonly number[];
  workStartTime: string;
  workEndTime: string;
  /** Where they stand right now, from the same source the workforce board reads. */
  presence: PresenceState;
  clockInGrace: number;
  clockOutGrace: number;
}

/**
 * Which of the day's four reminders have just become due for one person.
 *
 * Pure, and separated from everything around it, because this is the whole judgement: the
 * rest of the feature is a scheduler, a Telegram client and a table that stops a message
 * being sent twice. What decides whether somebody's phone buzzes is here, where it can be
 * read in one screen and tested without a database, a clock or a bot.
 *
 * Two rules run through all of it. A reminder is only sent while it still means something --
 * nobody is told to clock in when they already have, or to clock out when they never came in
 * or have already gone home -- and nobody is sent anything on a day they were not expected. A
 * channel that says something untrue about somebody's own morning is one they will mute, and
 * then they will miss the reminder that mattered.
 *
 * That first rule is why each of the four is addressed by presence rather than by the clock:
 * the morning pair goes to somebody with nothing recorded yet, the evening pair to somebody
 * still clocked in. Anybody else has already done what the message would ask of them.
 */
export function remindersDue(input: DueRemindersInput): ReminderKind[] {
  /*
   * Not a working day for this person, so none of the four applies.
   *
   * Read from their own policy rather than from a weekend constant: the working week is
   * configurable, this organisation's runs Sunday to Thursday, and a second opinion about
   * which days are the weekend is exactly the kind of thing that would message half the
   * office on a Friday.
   */
  if (!input.workingDays.includes(input.weekday)) {
    return [];
  }

  /*
   * Approved leave, and they did not come in anyway.
   *
   * The whole point of the check. Somebody on holiday does not need to hear that they have
   * not clocked in, and the presence they are compared against is the same one the workforce
   * board shows -- so "on leave" cannot mean one thing on the dashboard and another to the
   * thing that decides to message them at eight in the morning.
   */
  if (input.presence === 'ON_LEAVE') {
    return [];
  }

  const start = toMinutes(input.workStartTime);
  const end = toMinutes(input.workEndTime);
  const due: ReminderKind[] = [];

  /*
   * Both morning reminders are for somebody who has not clocked in.
   *
   * "Your shift starts now" used to go to everybody expected that day, whether or not they
   * had already clocked in -- so somebody at their desk since ten past eight was told at half
   * past to do the thing they had done twenty minutes earlier. A reminder to do something
   * already done is not a reminder, and a channel that sends them is one people mute.
   *
   * A clock-in that arrived during the grace period is likewise the answer to the chase, so
   * that is not sent either. `CLOCKED_OUT` is excluded by the same condition and for the same
   * reason: they clocked in at some point today, which is what both messages are asking for.
   */
  if (input.presence === 'NOT_STARTED') {
    if (isDue(input.minutesNow, start)) {
      due.push(ReminderKind.SHIFT_START);
    }

    if (isDue(input.minutesNow, start + input.clockInGrace)) {
      due.push(ReminderKind.MISSING_CLOCK_IN);
    }
  }

  // And both evening reminders are for somebody with a session still open, which is the
  // mirror of the morning: not somebody who already clocked out before the shift ended, and
  // not somebody who was never here.
  if (input.presence === 'CLOCKED_IN') {
    if (isDue(input.minutesNow, end)) {
      due.push(ReminderKind.SHIFT_END);
    }

    if (isDue(input.minutesNow, end + input.clockOutGrace)) {
      due.push(ReminderKind.MISSING_CLOCK_OUT);
    }
  }

  return due;
}

/**
 * Whether a moment has passed within the catch-up window.
 *
 * A moment past midnight is not due at all rather than wrapping round. A shift ending at
 * 23:45 with a thirty-minute chase would otherwise land at 00:15 -- on the next business
 * date, judged against a day whose presence has not been computed, and claiming a delivery
 * row that belongs to another date entirely. Skipping is the honest answer until the model
 * has night shifts in it.
 */
export function isDue(minutesNow: number, target: number): boolean {
  if (target >= 24 * 60) {
    return false;
  }

  const elapsed = minutesNow - target;

  return elapsed >= 0 && elapsed <= CATCH_UP_MINUTES;
}

/** `08:30:00` or `08:30` to minutes since midnight. */
export function toMinutes(clock: string): number {
  const [hours = '0', minutes = '0'] = clock.split(':');

  return Number(hours) * 60 + Number(minutes);
}

/**
 * `08:30:00` to `8:30 am`, matching what the rest of the product writes.
 *
 * A local copy of the web formatter rather than a shared one: this is the only place the API
 * renders a clock time for a person to read, and a package shared between a React app and a
 * NestJS service to hold nine lines would be the larger mistake. The convention it has to
 * match is named here so that a change on either side is a visible disagreement.
 */
export function formatClock(clock: string): string {
  const [rawHours = '0', minutes = '00'] = clock.split(':');
  const hours = Number(rawHours);

  if (!Number.isFinite(hours)) {
    return clock;
  }

  return `${String(hours % 12 === 0 ? 12 : hours % 12)}:${minutes} ${hours < 12 ? 'am' : 'pm'}`;
}
