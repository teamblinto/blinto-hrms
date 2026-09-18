import type { LeaveAutoApproval, LeavePolicyTier, LeavePolicyVerdict } from '@repo/types';

/**
 * Whether a leave request obeys the notice policy, and therefore approves itself.
 *
 * The whole module is pure arithmetic over two numbers -- how long the leave is, and how much
 * warning was given -- so the rule can be stated once and read by the service, the tests and
 * the request form without any of them reaching for a database.
 *
 * Nothing here tests a leave type's `code`. Which rule applies is a property of the type,
 * configured in Settings: sick leave approves itself because its row says `ALWAYS`, not
 * because anything here knows what sickness is.
 */

/** How the policy is expressed for one leave type. */
export interface LeaveTypePolicy {
  autoApproval: LeaveAutoApproval;
  /**
   * Length bands, shortest first. Only read for `BY_NOTICE`.
   *
   * Casual leave is `[{ upToDays: 1, noticeDays: 3 }, { upToDays: 3, noticeDays: 10 }]`: one
   * day needs three days' warning, two or three days need ten, and four is past every band,
   * which is how "no more than three casual days at a time" is expressed without a separate
   * maximum. Annual leave is a single band of five days at twenty-one days' notice.
   */
  policyTiers: readonly LeavePolicyTier[];
}

/**
 * Calendar days between applying and the first day of leave.
 *
 * Calendar rather than working days, because that is how somebody reads "apply ten days
 * before": they count on a calendar, not on a roster. Applying on the 15th for the 18th is
 * three days' notice, and applying on the day itself is none.
 *
 * Both arguments are `YYYY-MM-DD` in the organisation's own timezone, so a request filed late
 * in the evening in Dhaka is not counted as a day earlier because it was still yesterday
 * in UTC.
 */
export function noticeGiven(appliedOn: string, startDate: string): number {
  const from = Date.parse(`${appliedOn}T00:00:00Z`);
  const to = Date.parse(`${startDate}T00:00:00Z`);

  if (Number.isNaN(from) || Number.isNaN(to)) {
    return 0;
  }

  // Never negative: leave cannot start before it was applied for, and a negative figure
  // would read as notice owed rather than notice missing.
  return Math.max(0, Math.round((to - from) / 86_400_000));
}

/**
 * The band a request of this length falls in, or null when it is longer than any of them.
 *
 * Null is the "too long at a time" answer. It is not a missing rule -- it is the rule: a
 * four-day casual leave has no band, so no amount of notice brings it inside the policy.
 */
export function tierFor(
  tiers: readonly LeavePolicyTier[],
  requestedDays: number,
): LeavePolicyTier | null {
  return (
    [...tiers]
      .sort((left, right) => left.upToDays - right.upToDays)
      .find((tier) => requestedDays <= tier.upToDays) ?? null
  );
}

/**
 * Where a request stands against its leave type's policy.
 *
 * Three answers rather than two, because "needs a decision" and "broke the policy" are
 * different things and only one of them costs the employee anything. A maternity leave is
 * `NOT_ASSESSED`: it goes to the manager like any request always has, and nothing about it
 * is a departure from a rule the organisation wrote down.
 */
export function policyVerdict(
  policy: LeaveTypePolicy,
  requestedDays: number,
  notice: number,
): LeavePolicyVerdict {
  if (policy.autoApproval === 'ALWAYS') {
    return 'IN_POLICY';
  }

  if (policy.autoApproval === 'NEVER') {
    return 'NOT_ASSESSED';
  }

  const tier = tierFor(policy.policyTiers, requestedDays);

  if (!tier) {
    return 'OUT_OF_POLICY';
  }

  return notice >= tier.noticeDays ? 'IN_POLICY' : 'OUT_OF_POLICY';
}

/** Whether the verdict means the request needs nobody's decision. */
export function approvesItself(verdict: LeavePolicyVerdict): boolean {
  return verdict === 'IN_POLICY';
}

/**
 * Why a request fell outside the policy, in the words the employee is shown.
 *
 * Written as a fact rather than a refusal, because it is not one: the request still goes
 * through, it just goes to their manager instead of approving itself. Telling them which of
 * the two rules they missed is what lets them re-file it a day later and get the other
 * answer.
 */
export function outOfPolicyReason(
  policy: LeaveTypePolicy,
  requestedDays: number,
  notice: number,
): string | null {
  if (policyVerdict(policy, requestedDays, notice) !== 'OUT_OF_POLICY') {
    return null;
  }

  const tier = tierFor(policy.policyTiers, requestedDays);

  if (!tier) {
    const longest = [...policy.policyTiers].sort(
      (left, right) => right.upToDays - left.upToDays,
    )[0];

    return longest
      ? `The policy allows up to ${String(longest.upToDays)} day(s) of this leave at a time.`
      : 'This leave type has no length the policy allows without a decision.';
  }

  const band = tier.upToDays === 1 ? 'One day' : `Up to ${String(tier.upToDays)} days`;

  return `${band} of this leave needs ${String(tier.noticeDays)} days' notice, and ${String(
    notice,
  )} was given.`;
}
