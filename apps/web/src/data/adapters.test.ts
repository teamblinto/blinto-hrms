import type { PresenceState, WorkforceMemberStatus, WorkforceStatus } from '@repo/types';
import { describe, expect, it } from 'vitest';

import { toWorkforceMembers } from './adapters';

function member(
  name: string,
  presence: PresenceState,
  extra: Partial<WorkforceMemberStatus> = {},
): WorkforceMemberStatus {
  return {
    employee: {
      id: `id-${name}`,
      employeeId: `EMP-${name}`,
      employeeCode: `BLT-${name}`,
      firstName: name,
      lastName: 'Person',
      fullName: `${name} Person`,
      designation: 'Engineer',
      department: 'Engineering',
      avatarUrl: null,
    },
    presence,
    firstClockInAt: null,
    leaveTypeName: null,
    ...extra,
  };
}

function board(...members: WorkforceMemberStatus[]): WorkforceStatus {
  return {
    presentCount: members.filter((entry) => entry.presence === 'CLOCKED_IN').length,
    onLeaveCount: members.filter((entry) => entry.presence === 'ON_LEAVE').length,
    totalCount: members.length,
    members,
  };
}

describe('the workforce board', () => {
  it('puts the people who are here at the top', () => {
    // The panel answers "who is in right now". Ordered by name, as the server sends them,
    // the one person actually in the office sat wherever the alphabet put them.
    const members = toWorkforceMembers(
      board(
        member('Anwar', 'NOT_STARTED'),
        member('Bilal', 'ON_LEAVE'),
        member('Chowdhury', 'CLOCKED_IN'),
        member('Dilara', 'CLOCKED_OUT'),
      ),
    );

    expect(members.map((entry) => entry.name)).toEqual([
      'Chowdhury Person',
      'Dilara Person',
      'Bilal Person',
      'Anwar Person',
    ]);
  });

  it('keeps the server order among people in the same state', () => {
    // The sort is stable, so a shared presence leaves the alphabet intact rather than
    // reshuffling the board on every refetch.
    const members = toWorkforceMembers(
      board(
        member('Anwar', 'CLOCKED_IN'),
        member('Bilal', 'CLOCKED_IN'),
        member('Chowdhury', 'CLOCKED_IN'),
      ),
    );

    expect(members.map((entry) => entry.name)).toEqual([
      'Anwar Person',
      'Bilal Person',
      'Chowdhury Person',
    ]);
  });

  it('does not report somebody who never arrived as clocked in', () => {
    /*
     * The bug this replaces. Presence collapsed to "on leave or clocked in", so both an
     * employee who had gone home and one who had not come in at all were drawn with a green
     * "Clocked in" tag -- on the one panel whose entire purpose is saying who is present.
     */
    const members = toWorkforceMembers(
      board(member('Anwar', 'NOT_STARTED'), member('Bilal', 'CLOCKED_OUT')),
    );

    expect(members.map((entry) => entry.state)).toEqual(['clocked-out', 'not-started']);
    expect(members.every((entry) => entry.state !== 'clocked-in')).toBe(true);
  });

  it('explains each absence in its own terms', () => {
    const members = toWorkforceMembers(
      board(
        member('Anwar', 'ON_LEAVE', { leaveTypeName: 'Sick Leave' }),
        member('Bilal', 'NOT_STARTED'),
      ),
    );

    expect(members.map((entry) => entry.detail)).toEqual(['Sick Leave', 'Not in yet']);
  });

  it('leaves the array it was given untouched', () => {
    // It belongs to the query cache: sorting in place would reorder it for every other
    // reader of the same data.
    const source = board(member('Anwar', 'NOT_STARTED'), member('Bilal', 'CLOCKED_IN'));

    toWorkforceMembers(source);

    expect(source.members.map((entry) => entry.employee.firstName)).toEqual(['Anwar', 'Bilal']);
  });
});
