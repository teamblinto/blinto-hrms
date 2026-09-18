import {
  countLeaveMonth,
  leaveScore,
  MINIMUM_SCORE,
  type ScorableLeave,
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
