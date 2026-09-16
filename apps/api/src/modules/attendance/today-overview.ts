import type { TodayCounts, TodayState } from '@repo/types';

import { toMinutes } from '../reminders/due-reminders';

/** One person's day, reduced to the facts that decide where they are counted. */
export interface TodayFacts {
  /** Their own policy rosters them today, and today is not a public holiday. */
  rostered: boolean;
  /** Approved leave covering today. */
  onLeave: boolean;
  /** They clocked in at least once, whether or not they are still here. */
  arrived: boolean;
  /** A session is open right now. */
  working: boolean;
}

/**
 * Where somebody stands today.
 *
 * The order of the tests is the whole rule, and two of them are worth stating:
 *
 * Arriving beats leave. Somebody who clocks in on a day they had booked off worked that day,
 * and filing them under "on leave" would lose it -- the board would show a person at their
 * desk as away.
 *
 * Arriving also beats the roster. Somebody who comes in on a day their policy does not cover
 * is present, not `NOT_EXPECTED`; work that happened is not undone by a calendar.
 */
export function todayStateOf(facts: TodayFacts): TodayState {
  if (facts.working) {
    return 'STILL_IN';
  }

  if (facts.arrived) {
    return 'LEFT';
  }

  if (facts.onLeave) {
    return 'ON_LEAVE';
  }

  return facts.rostered ? 'NOT_CHECKED_IN' : 'NOT_EXPECTED';
}

/** Whether this state counts as having been at work today. Both halves of present. */
export function isPresent(state: TodayState): boolean {
  return state === 'STILL_IN' || state === 'LEFT';
}

/** One member, as the counting needs them. */
export interface CountableMember {
  state: TodayState;
  late: boolean;
}

/**
 * The four figures, counted once so no two of them can disagree.
 *
 * `expected` is `present + notCheckedIn` by construction rather than by a separate count of
 * who was rostered. Deriving it is what guarantees the card reconciles: every person expected
 * to work either turned up or did not, and there is no third bucket for the arithmetic to
 * leak into. Counting it independently would let "12 / 17" sit above a list of 12 present and
 * 4 missing, and nothing in the code would notice.
 *
 * Leave is outside the denominator. Somebody excused is not a shortfall, and including them
 * would report a fully staffed day as understaffed every time somebody took a holiday.
 *
 * `late` is counted over the present only. It is a property of an arrival, so somebody who
 * never arrived cannot be late however overdue they are -- that is what `notCheckedIn` is
 * for, and double-counting them would inflate both.
 */
export function countToday(members: readonly CountableMember[]): TodayCounts {
  const of = (state: TodayState): number =>
    members.filter((member) => member.state === state).length;

  const stillIn = of('STILL_IN');
  const left = of('LEFT');
  const present = stillIn + left;
  const notCheckedIn = of('NOT_CHECKED_IN');

  return {
    expected: present + notCheckedIn,
    present,
    stillIn,
    left,
    onLeave: of('ON_LEAVE'),
    late: members.filter((member) => member.late && isPresent(member.state)).length,
    notCheckedIn,
  };
}

/**
 * Whether somebody's shift has started, so their absence is worth raising.
 *
 * Measured against their own shift rather than one office-wide time: flagging an eleven
 * o'clock starter at nine would teach whoever reads the panel to ignore it, which is the only
 * way an alert list actually fails.
 *
 * Unknown shift means no: a person no policy covers has no moment to be late against, and
 * guessing one would put somebody on a list of exceptions for a reason nobody can check.
 */
export function shiftHasStarted(nowTime: string, shiftStartTime: string | null): boolean {
  if (!shiftStartTime) {
    return false;
  }

  return toMinutes(nowTime) >= toMinutes(shiftStartTime);
}
