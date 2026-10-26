import type { LeaveScoreCriterion } from '@repo/types';

/**
 * Where every month starts, for leave as for attendance.
 *
 * The same shape deliberately: two cards side by side that were scored on different scales
 * would need a legend to compare, and the whole reason they sit together is that they are
 * two halves of one question about the month.
 */
export const STARTING_SCORE = 100;

/** What each departure from the leave policy costs. */
export const PENALTY = {
  /**
   * Per request filed outside the notice policy, whatever HR decided about it -- unless the
   * request was later cancelled, which reverses it.
   */
  outOfPolicyRequest: 10,
  /**
   * Disabled. Handover tracking is switched off, so nothing is ever counted against it; the
   * figure stays only so a stored administrator adjustment keeps its price.
   */
  missingHandover: 10,
  /** Per leave that was refused and taken anyway. */
  unapprovedLeave: 20,
} as const;

/**
 * The floor.
 *
 * Unlike an unbounded figure, a score that stops at zero cannot say how much worse than
 * nothing a month was -- and that is the intended reading here. Below zero is not a
 * distinction the people using this card act on differently, and "0 out of 100" is a sentence
 * everybody understands without having to be told the scale runs past it.
 */
export const MINIMUM_SCORE = 0;

export interface LeaveScoreCounts {
  /** Requests filed outside the notice policy. */
  outOfPolicyRequestCount: number;
  /** Approved leave the manager marked as having no handover. */
  missingHandoverCount: number;
  /** Refused leave the employee took regardless. */
  unapprovedLeaveCount: number;
}

/**
 * The month's leave score.
 *
 * Approved leave costs nothing, and that is the point of the card rather than an omission:
 * taking the days you are entitled to is not a fault, so a month with three approved days and
 * nothing else reads 100. What the score measures is how the leave was asked for and handed
 * over, which is the part an employee controls.
 */
export function leaveScore(counts: LeaveScoreCounts): number {
  const deducted =
    STARTING_SCORE -
    PENALTY.outOfPolicyRequest * counts.outOfPolicyRequestCount -
    PENALTY.missingHandover * counts.missingHandoverCount -
    PENALTY.unapprovedLeave * counts.unapprovedLeaveCount;

  return Math.max(MINIMUM_SCORE, deducted);
}

/**
 * Each deduction in points, by criterion -- the figures an administrator may override.
 * {@link leaveScore} is 100 minus these, floored.
 */
/** Each criterion as the adjustment layer needs it: how many, what one costs, and the total. */
export function leaveCriteria(
  counts: LeaveScoreCounts,
): Record<LeaveScoreCriterion, { count: number; pointsEach: number; deduction: number }> {
  const deductions = leaveDeductions(counts);

  return {
    OUT_OF_POLICY_REQUEST: {
      count: counts.outOfPolicyRequestCount,
      pointsEach: PENALTY.outOfPolicyRequest,
      deduction: deductions.OUT_OF_POLICY_REQUEST,
    },
    MISSING_HANDOVER: {
      count: counts.missingHandoverCount,
      pointsEach: PENALTY.missingHandover,
      deduction: deductions.MISSING_HANDOVER,
    },
    UNAPPROVED_LEAVE: {
      count: counts.unapprovedLeaveCount,
      pointsEach: PENALTY.unapprovedLeave,
      deduction: deductions.UNAPPROVED_LEAVE,
    },
  };
}

export function leaveDeductions(counts: LeaveScoreCounts): Record<LeaveScoreCriterion, number> {
  return {
    OUT_OF_POLICY_REQUEST: PENALTY.outOfPolicyRequest * counts.outOfPolicyRequestCount,
    MISSING_HANDOVER: PENALTY.missingHandover * counts.missingHandoverCount,
    UNAPPROVED_LEAVE: PENALTY.unapprovedLeave * counts.unapprovedLeaveCount,
  };
}

/** One leave in the month, reduced to the three facts the score is counted from. */
export interface ScorableLeave {
  outOfPolicy: boolean;
  /** Null when the type needs no handover, or the leave was never approved. */
  handoverDone: boolean | null;
  /** Refused, and the employee was absent on at least one of its working days anyway. */
  takenWithoutApproval: boolean;
}

/**
 * One filed request, reduced to what the score reads.
 *
 * The rules, in one place:
 *
 * - **A request inside the notice policy costs nothing**, pending, approved or rejected.
 * - **A request outside it costs the policy's ten points** -- once, when it was filed. HR
 *   approving it adds nothing and rejecting it takes nothing away: the verdict is about how
 *   the leave was asked for, not about what was decided.
 * - **A cancelled request costs nothing.** Cancelling reverses the request's score impact
 *   along with its balance, whether the employee withdrew it or agreed to HR's request.
 * - **A missing handover costs nothing.** Handover tracking is disabled.
 */
export function scorableLeave(
  leave: { status: string; policyVerdict: string },
  takenWithoutApproval: boolean,
): ScorableLeave {
  return {
    outOfPolicy: leave.status !== 'CANCELLED' && leave.policyVerdict === 'OUT_OF_POLICY',
    handoverDone: null,
    takenWithoutApproval,
  };
}

/**
 * Counts a month from the leaves that fall in it.
 *
 * Counted per request rather than per day, for all three terms. A five-day leave filed two
 * days late is one late request, not five -- there was one decision to make and it was made
 * once -- and charging fifty points for it would put a month past the floor on a single
 * slip.
 */
export function countLeaveMonth(leaves: readonly ScorableLeave[]): LeaveScoreCounts {
  return {
    outOfPolicyRequestCount: leaves.filter((leave) => leave.outOfPolicy).length,
    missingHandoverCount: leaves.filter((leave) => leave.handoverDone === false).length,
    unapprovedLeaveCount: leaves.filter((leave) => leave.takenWithoutApproval).length,
  };
}
