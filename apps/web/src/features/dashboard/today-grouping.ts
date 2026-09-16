import type { TodayAttention, TodayMember, TodayState } from '@repo/types';

/**
 * Which figure the roster below is showing.
 *
 * `null` is "everybody", which is what the page opens on: the four cards answer "how is today
 * going", and narrowing to one of them is a follow-up question rather than a starting state.
 */
export type TodayFilter = 'PRESENT' | 'ON_LEAVE' | 'LATE' | 'NOT_CHECKED_IN' | null;

/** Which states each card opens into. Late is a property of a present member, not a state. */
const STATES: Record<Exclude<TodayFilter, null>, readonly TodayState[]> = {
  LATE: ['STILL_IN', 'LEFT'],
  NOT_CHECKED_IN: ['NOT_CHECKED_IN'],
  ON_LEAVE: ['ON_LEAVE'],
  PRESENT: ['STILL_IN', 'LEFT'],
};

/**
 * The order the roster reads in, which is the order somebody scans for a problem.
 *
 * Missing first: it is the only group with something to do about it. Then the people still
 * here, then those who have gone home, then those away -- each less actionable than the last.
 */
const ORDER: Record<TodayState, number> = {
  LEFT: 3,
  NOT_CHECKED_IN: 0,
  NOT_EXPECTED: 4,
  ON_LEAVE: 2,
  STILL_IN: 1,
};

/**
 * The people behind one of the four figures.
 *
 * Filtered from the array the cards were counted from rather than fetched again, which is
 * what makes a card saying twelve over a list of eleven unreachable. `LATE` is the one filter
 * that is not simply a state: somebody is late by virtue of how they arrived, so the group is
 * the present who were late rather than a group they could be in without arriving at all.
 *
 * Copied before sorting, because the array belongs to the query cache and sorting in place
 * would reorder it for every other reader of the same data.
 */
export function membersFor(members: readonly TodayMember[], filter: TodayFilter): TodayMember[] {
  const matching =
    filter === null
      ? [...members]
      : members.filter(
          (member) => STATES[filter].includes(member.state) && (filter !== 'LATE' || member.late),
        );

  return matching.sort(
    (left, right) =>
      ORDER[left.state] - ORDER[right.state] ||
      left.employee.fullName.localeCompare(right.employee.fullName),
  );
}

/**
 * Whether the exceptions panel has anything to say. Read by the dashboard so it can leave it
 * out entirely.
 *
 * A panel of exceptions that renders "no exceptions" is a contradiction in terms: its whole
 * value is that its presence means something, and a version that is always there teaches the
 * reader to stop noticing it.
 */
export function hasAttention(attention: TodayAttention): boolean {
  return attention.missing.length > 0 || attention.reviewCount > 0 || attention.signupCount > 0;
}
