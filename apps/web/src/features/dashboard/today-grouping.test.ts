import type { TodayMember, TodayState } from '@repo/types';
import { describe, expect, it } from 'vitest';

import { buildTodayMember } from '@/test/api-mock';

import { hasAttention, membersFor } from './today-grouping';

function member(name: string, state: TodayState, late = false): TodayMember {
  return buildTodayMember(name, state, { late });
}

const ROSTER = [
  member('Zara Khan', 'LEFT'),
  member('Abu Sayem', 'STILL_IN', true),
  member('Rafsan Zahid', 'NOT_CHECKED_IN'),
  member('Nadia Islam', 'ON_LEAVE'),
  member('Tanvir Alam', 'NOT_EXPECTED'),
];

describe('the people behind a figure', () => {
  it('shows everybody when no card is pressed', () => {
    expect(membersFor(ROSTER, null)).toHaveLength(5);
  });

  it('counts both halves of present, here and gone home', () => {
    const present = membersFor(ROSTER, 'PRESENT').map((one) => one.employee.fullName);

    expect(present).toEqual(['Abu Sayem', 'Zara Khan']);
  });

  it('gives Late the present who were late, not a state of its own', () => {
    // Somebody cannot be late without having arrived, however overdue they are -- that is
    // what Not Checked In is for.
    const late = membersFor(
      [...ROSTER, member('Late Absentee', 'NOT_CHECKED_IN', true)],
      'LATE',
    ).map((one) => one.employee.fullName);

    expect(late).toEqual(['Abu Sayem']);
  });

  it('puts the missing first, because they are the only group to act on', () => {
    const order = membersFor(ROSTER, null).map((one) => one.state);

    expect(order).toEqual(['NOT_CHECKED_IN', 'STILL_IN', 'ON_LEAVE', 'LEFT', 'NOT_EXPECTED']);
  });

  it('leaves the cached array alone rather than sorting it in place', () => {
    // The array belongs to the query cache; reordering it would reorder it for every other
    // reader of the same data.
    const original = ROSTER.map((one) => one.employee.fullName);

    membersFor(ROSTER, null);

    expect(ROSTER.map((one) => one.employee.fullName)).toEqual(original);
  });
});

describe('whether the exceptions panel has anything to say', () => {
  it('is silent on a day with nothing wrong', () => {
    expect(hasAttention({ missing: [], reviewCount: 0, signupCount: 0 })).toBe(false);
  });

  it('speaks up for any one of the three', () => {
    expect(
      hasAttention({ missing: [member('A', 'NOT_CHECKED_IN')], reviewCount: 0, signupCount: 0 }),
    ).toBe(true);
    expect(hasAttention({ missing: [], reviewCount: 1, signupCount: 0 })).toBe(true);
    expect(hasAttention({ missing: [], reviewCount: 0, signupCount: 1 })).toBe(true);
  });
});
