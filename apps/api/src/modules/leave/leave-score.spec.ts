import {
  countLeaveMonth,
  leaveScore,
  MINIMUM_SCORE,
  type ScorableLeave,
  scorableLeave,
  STARTING_SCORE,
} from './leave-score';

function leave(overrides: Partial<ScorableLeave> = {}): ScorableLeave {
  return { outOfPolicy: false, handoverDone: true, takenWithoutApproval: false, ...overrides };
}

describe('the leave score', () => {
  it('starts at 100 for a month with nothing to report', () => {
    expect(
      leaveScore({ outOfPolicyRequestCount: 0, missingHandoverCount: 0, unapprovedLeaveCount: 0 }),
    ).toBe(STARTING_SCORE);
  });

  it('works the policy’s own example', () => {
    /*
     * Three days of approved leave, one late request, one missing handover, nothing taken
     * without approval:
     *   100 - 10 - 10 = 80
     * The approved days appear nowhere in the arithmetic, which is the point being made.
     */
    expect(
      leaveScore({ outOfPolicyRequestCount: 1, missingHandoverCount: 1, unapprovedLeaveCount: 0 }),
    ).toBe(80);
  });

  it('charges twice as much for leave taken without approval', () => {
    expect(
      leaveScore({ outOfPolicyRequestCount: 1, missingHandoverCount: 0, unapprovedLeaveCount: 0 }),
    ).toBe(90);
    expect(
      leaveScore({ outOfPolicyRequestCount: 0, missingHandoverCount: 1, unapprovedLeaveCount: 0 }),
    ).toBe(90);
    expect(
      leaveScore({ outOfPolicyRequestCount: 0, missingHandoverCount: 0, unapprovedLeaveCount: 1 }),
    ).toBe(80);
  });

  it('stops at zero', () => {
    expect(
      leaveScore({ outOfPolicyRequestCount: 5, missingHandoverCount: 5, unapprovedLeaveCount: 5 }),
    ).toBe(MINIMUM_SCORE);
  });
});

describe('counting a month from its leaves', () => {
  it('costs nothing for approved leave that was asked for properly and handed over', () => {
    const counts = countLeaveMonth([leave(), leave(), leave()]);

    expect(counts).toEqual({
      outOfPolicyRequestCount: 0,
      missingHandoverCount: 0,
      unapprovedLeaveCount: 0,
    });
    expect(leaveScore(counts)).toBe(100);
  });

  it('counts a late request once, however long the leave was', () => {
    // One decision was made about it, once; charging per day would put a month past the
    // floor on a single slip.
    expect(countLeaveMonth([leave({ outOfPolicy: true })]).outOfPolicyRequestCount).toBe(1);
  });

  it('counts a handover only when the manager has said it was not done', () => {
    /*
     * Null is a leave with no handover question -- sick leave, or leave never approved --
     * and is not the same as "no". Only an explicit false costs anything.
     */
    const counts = countLeaveMonth([
      leave({ handoverDone: false }),
      leave({ handoverDone: null }),
      leave({ handoverDone: true }),
    ]);

    expect(counts.missingHandoverCount).toBe(1);
  });

  it('counts refused leave only when it was taken anyway', () => {
    const counts = countLeaveMonth([
      leave({ takenWithoutApproval: true }),
      leave({ takenWithoutApproval: false }),
    ]);

    expect(counts.unapprovedLeaveCount).toBe(1);
    expect(leaveScore(counts)).toBe(80);
  });

  it('charges every term a single leave earns', () => {
    // Asked for late, refused, taken anyway: that is 30 points from one request.
    const counts = countLeaveMonth([leave({ outOfPolicy: true, takenWithoutApproval: true })]);

    expect(leaveScore(counts)).toBe(70);
  });
});

describe('scorableLeave: what one request costs', () => {
  const statuses = ['PENDING', 'APPROVED', 'REJECTED'] as const;

  it('costs nothing for a request inside the policy, whatever HR decided', () => {
    for (const status of statuses) {
      expect(scorableLeave({ status, policyVerdict: 'IN_POLICY' }, false).outOfPolicy).toBe(false);
      expect(scorableLeave({ status, policyVerdict: 'NOT_ASSESSED' }, false).outOfPolicy).toBe(
        false,
      );
    }
  });

  it('costs the policy deduction once for a late request, pending, approved or rejected alike', () => {
    const month = countLeaveMonth(
      statuses.map((status) => scorableLeave({ status, policyVerdict: 'OUT_OF_POLICY' }, false)),
    );

    // One per request -- approval adds no second deduction, rejection none of its own.
    expect(month.outOfPolicyRequestCount).toBe(3);
    expect(leaveScore(month)).toBe(70);
  });

  it('reverses the deduction when the request is cancelled', () => {
    const cancelled = scorableLeave({ status: 'CANCELLED', policyVerdict: 'OUT_OF_POLICY' }, false);

    expect(cancelled.outOfPolicy).toBe(false);
    expect(leaveScore(countLeaveMonth([cancelled]))).toBe(100);
  });

  it('never deducts for a missing handover', () => {
    for (const status of [...statuses, 'CANCELLED'] as const) {
      expect(scorableLeave({ status, policyVerdict: 'IN_POLICY' }, false).handoverDone).toBeNull();
    }

    const month = countLeaveMonth([
      scorableLeave({ status: 'APPROVED', policyVerdict: 'IN_POLICY' }, false),
      scorableLeave({ status: 'APPROVED', policyVerdict: 'IN_POLICY' }, false),
    ]);

    expect(month.missingHandoverCount).toBe(0);
    expect(leaveScore(month)).toBe(100);
  });

  it('keeps the existing deduction for refused leave taken anyway', () => {
    const month = countLeaveMonth([
      scorableLeave({ status: 'REJECTED', policyVerdict: 'IN_POLICY' }, true),
    ]);

    expect(month.unapprovedLeaveCount).toBe(1);
    expect(leaveScore(month)).toBe(80);
  });
});
