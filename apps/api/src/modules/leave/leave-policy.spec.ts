import {
  approvesItself,
  type LeaveTypePolicy,
  noticeGiven,
  outOfPolicyReason,
  policyVerdict,
  tierFor,
} from './leave-policy';

/** Blinto's own rules, as the migration seeds them. */
const SICK: LeaveTypePolicy = { autoApproval: 'ALWAYS', policyTiers: [] };
const CASUAL: LeaveTypePolicy = {
  autoApproval: 'BY_NOTICE',
  policyTiers: [
    { upToDays: 1, noticeDays: 3 },
    { upToDays: 3, noticeDays: 10 },
  ],
};
const ANNUAL: LeaveTypePolicy = {
  autoApproval: 'BY_NOTICE',
  policyTiers: [{ upToDays: 5, noticeDays: 21 }],
};
const MATERNITY: LeaveTypePolicy = { autoApproval: 'NEVER', policyTiers: [] };

describe('how much notice was given', () => {
  it('counts calendar days from applying to the first day of leave', () => {
    // The policy's own example: leave on the 18th, applied for on the 15th, is three days.
    expect(noticeGiven('2026-09-15', '2026-09-18')).toBe(3);
  });

  it('counts applying on the day as no notice at all', () => {
    expect(noticeGiven('2026-09-18', '2026-09-18')).toBe(0);
  });

  it('never reports negative notice', () => {
    // Leave cannot start before it was applied for, and a negative figure would read as
    // notice owed rather than notice missing.
    expect(noticeGiven('2026-09-20', '2026-09-18')).toBe(0);
  });

  it('counts across a month boundary without a calendar library', () => {
    expect(noticeGiven('2026-09-25', '2026-10-05')).toBe(10);
  });
});

describe('which band a request falls in', () => {
  it('finds the shortest band that covers the request', () => {
    expect(tierFor(CASUAL.policyTiers, 1)).toEqual({ upToDays: 1, noticeDays: 3 });
    expect(tierFor(CASUAL.policyTiers, 2)).toEqual({ upToDays: 3, noticeDays: 10 });
    expect(tierFor(CASUAL.policyTiers, 3)).toEqual({ upToDays: 3, noticeDays: 10 });
  });

  it('has no band for a request longer than every band', () => {
    // Four casual days at a time is past the policy, however early it is asked for.
    expect(tierFor(CASUAL.policyTiers, 4)).toBeNull();
    expect(tierFor(ANNUAL.policyTiers, 6)).toBeNull();
  });

  it('reads the bands in length order, whichever way they were saved', () => {
    const reversed = [...CASUAL.policyTiers].reverse();

    expect(tierFor(reversed, 1)).toEqual({ upToDays: 1, noticeDays: 3 });
  });
});

describe('the verdict', () => {
  it('always approves sick leave, however late it is asked for', () => {
    expect(policyVerdict(SICK, 1, 0)).toBe('IN_POLICY');
    expect(policyVerdict(SICK, 10, 0)).toBe('IN_POLICY');
  });

  it('approves one casual day asked for three days ahead', () => {
    expect(policyVerdict(CASUAL, 1, 3)).toBe('IN_POLICY');
    expect(policyVerdict(CASUAL, 1, 2)).toBe('OUT_OF_POLICY');
  });

  it('needs ten days for two or three casual days', () => {
    // The example in the policy's own words: three days' notice is enough for one day, and
    // not for two.
    expect(policyVerdict(CASUAL, 2, 3)).toBe('OUT_OF_POLICY');
    expect(policyVerdict(CASUAL, 2, 10)).toBe('IN_POLICY');
    expect(policyVerdict(CASUAL, 3, 10)).toBe('IN_POLICY');
    expect(policyVerdict(CASUAL, 3, 9)).toBe('OUT_OF_POLICY');
  });

  it('never approves more than three casual days at a time', () => {
    expect(policyVerdict(CASUAL, 4, 60)).toBe('OUT_OF_POLICY');
  });

  it('approves up to five annual days at three weeks’ notice', () => {
    expect(policyVerdict(ANNUAL, 5, 21)).toBe('IN_POLICY');
    expect(policyVerdict(ANNUAL, 5, 20)).toBe('OUT_OF_POLICY');
    expect(policyVerdict(ANNUAL, 6, 21)).toBe('OUT_OF_POLICY');
  });

  it('leaves a type with no notice rule unassessed', () => {
    /*
     * Not a departure from anything: maternity leave goes to a manager like every request
     * always has, and nothing about it costs the employee a point.
     */
    expect(policyVerdict(MATERNITY, 30, 0)).toBe('NOT_ASSESSED');
    expect(approvesItself('NOT_ASSESSED')).toBe(false);
  });

  it('treats a BY_NOTICE type with no bands as always needing a decision', () => {
    // Half-configured is not the same as "anything goes".
    expect(policyVerdict({ autoApproval: 'BY_NOTICE', policyTiers: [] }, 1, 30)).toBe(
      'OUT_OF_POLICY',
    );
  });
});

describe('what the employee is told', () => {
  it('says nothing about a request inside the policy', () => {
    expect(outOfPolicyReason(CASUAL, 1, 3)).toBeNull();
    expect(outOfPolicyReason(SICK, 1, 0)).toBeNull();
  });

  it('names the notice that was needed and the notice that was given', () => {
    expect(outOfPolicyReason(CASUAL, 1, 2)).toBe(
      "One day of this leave needs 3 days' notice, and 2 was given.",
    );
    expect(outOfPolicyReason(CASUAL, 3, 4)).toBe(
      "Up to 3 days of this leave needs 10 days' notice, and 4 was given.",
    );
  });

  it('names the longest the policy allows when the request is longer', () => {
    expect(outOfPolicyReason(CASUAL, 4, 60)).toBe(
      'The policy allows up to 3 day(s) of this leave at a time.',
    );
  });
});
