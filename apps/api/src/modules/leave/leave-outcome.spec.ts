import { LEAVE_OUTCOME_VALUES } from '@repo/types';
import { IsNull, Not } from 'typeorm';

import { LeaveRequestStatus } from '../../database/enums';
import { outcomeWhere } from './leave.service';

/**
 * The rule that decides what each card above the leave history counts, and what clicking it
 * lists. Both read this one function, so the guard here is that the six outcomes carve the
 * table into parts that do not overlap and leave nothing that matters out.
 */
describe('what each leave outcome covers', () => {
  it('separates leave the policy granted from leave a person agreed to', () => {
    // Both are APPROVED in the database, which is exactly why the status alone cannot say
    // whether anybody actually looked at the request.
    expect(outcomeWhere('AUTO_APPROVED')).toEqual({
      status: LeaveRequestStatus.APPROVED,
      autoApproved: true,
    });
    expect(outcomeWhere('APPROVED')).toEqual({
      status: LeaveRequestStatus.APPROVED,
      autoApproved: false,
    });
  });

  it('separates a request taken back from leave that was granted and then called off', () => {
    /*
     * Both are CANCELLED, and `reviewedAt` is what tells them apart: it is set the moment
     * anything is decided, the policy's own approvals included, so on a cancelled row it
     * answers "had this ever been granted".
     */
    expect(outcomeWhere('WITHDRAWN')).toEqual({
      status: LeaveRequestStatus.CANCELLED,
      reviewedAt: IsNull(),
    });
    expect(outcomeWhere('CANCELLED')).toEqual({
      status: LeaveRequestStatus.CANCELLED,
      reviewedAt: Not(IsNull()),
    });
  });

  it('covers every status a filed request can be in, and no drafts', () => {
    const statuses = LEAVE_OUTCOME_VALUES.map((outcome) => outcomeWhere(outcome).status);

    expect(new Set(statuses)).toEqual(
      new Set([
        LeaveRequestStatus.PENDING,
        LeaveRequestStatus.APPROVED,
        LeaveRequestStatus.REJECTED,
        LeaveRequestStatus.CANCELLED,
      ]),
    );
    // A draft was never asked for: nobody was told about it and it is not history yet.
    expect(statuses).not.toContain(LeaveRequestStatus.DRAFT);
  });

  it('gives each outcome a condition of its own', () => {
    // Two outcomes matching the same rows would double-count every request between them, and
    // the cards are meant to add up to the total beside them.
    const rules = LEAVE_OUTCOME_VALUES.map((outcome) => JSON.stringify(outcomeWhere(outcome)));

    expect(new Set(rules).size).toBe(LEAVE_OUTCOME_VALUES.length);
  });
});
