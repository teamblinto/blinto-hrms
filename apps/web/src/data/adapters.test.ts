import type {
  LeaveRequest as ApiLeaveRequest,
  PresenceState,
  WorkforceMemberStatus,
  WorkforceStatus,
} from '@repo/types';
import { describe, expect, it } from 'vitest';

import { LEAVE_REQUEST_POLICY_DEFAULTS } from '@/test/api-mock';

import { toLeaveRequest, toWorkforceMembers } from './adapters';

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

function buildRequest(status: ApiLeaveRequest['status']): ApiLeaveRequest {
  return {
    // Nobody has asked to cancel it, which is the ordinary case.
    cancellation: null,
    id: 'request-id',
    employee: {
      id: 'user-id',
      employeeId: 'EMP-0001',
      employeeCode: 'BLT-0001',
      firstName: 'Imran',
      lastName: 'Hossain',
      fullName: 'Imran Hossain',
      designation: null,
      department: null,
      avatarUrl: null,
    },
    leaveTypeId: 'type-id',
    leaveTypeName: 'Annual Leave',
    color: '#0048b5',
    leaveYear: 2026,
    startDate: '2026-07-01',
    endDate: '2026-07-03',
    requestedDays: 3,
    urgency: 'REGULAR',
    reason: 'Family',
    status,
    appliedAt: '2026-06-20T00:00:00.000Z',
    reviewedBy: null,
    reviewedAt: null,
    reviewComment: null,
    days: [],
    ...LEAVE_REQUEST_POLICY_DEFAULTS,
  };
}

describe('the decision on a leave request', () => {
  it('carries the reviewer’s note through to the client', () => {
    /*
     * The bug this pins down: the note was dropped here.
     *
     * The server requires a comment before a request can be declined -- so there is always
     * something to read -- and the API has always sent it. This adapter discarded it along
     * with who decided and when, so the person who filed the request was shown the word
     * Rejected and nothing else. The one thing they need, and the one thing the reviewer
     * took the trouble to write.
     */
    const declined = toLeaveRequest({
      ...buildRequest('REJECTED'),
      reviewComment: 'We already have two people away that week.',
      reviewedAt: '2026-06-22T09:00:00.000Z',
      reviewedBy: {
        id: 'reviewer-id',
        employeeId: 'EMP-0002',
        employeeCode: 'BLT-0002',
        firstName: 'Nadia',
        lastName: 'Karim',
        fullName: 'Nadia Karim',
        designation: 'HR Manager',
        department: 'People',
        avatarUrl: null,
      },
    });

    expect(declined.reviewComment).toBe('We already have two people away that week.');
    expect(declined.reviewedBy).toBe('Nadia Karim');
    expect(declined.reviewedAt).toBe('2026-06-22T09:00:00.000Z');
  });

  it('leaves them null on a request nobody has decided yet', () => {
    const pending = toLeaveRequest(buildRequest('PENDING'));

    expect(pending.reviewComment).toBeNull();
    expect(pending.reviewedBy).toBeNull();
  });
});

describe('what became of a leave request', () => {
  it('shows a withdrawn request as withdrawn, not rejected', () => {
    /*
     * The two were the same value, and they are not the same event.
     *
     * Rejected is a decision somebody made about the employee; withdrawn is a decision the
     * employee made themselves. Collapsing the second into the first told everybody who
     * read the record afterwards -- the employee, HR, the audit trail on their page -- that
     * their request had been refused when nobody had refused anything.
     */
    expect(toLeaveRequest(buildRequest('CANCELLED')).status).toBe('withdrawn');
    expect(toLeaveRequest(buildRequest('CANCELLED')).status).not.toBe('rejected');
  });

  it('still shows a refused request as rejected', () => {
    expect(toLeaveRequest(buildRequest('REJECTED')).status).toBe('rejected');
  });

  it('maps the decided and undecided states as before', () => {
    expect(toLeaveRequest(buildRequest('APPROVED')).status).toBe('approved');
    expect(toLeaveRequest(buildRequest('PENDING')).status).toBe('pending');
    // A draft is not yet anybody's problem, so it reads as awaiting action.
    expect(toLeaveRequest(buildRequest('DRAFT')).status).toBe('pending');
  });
});
