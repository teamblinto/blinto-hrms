import type { ScoreCriterion } from '@repo/types';

/** What each deduction is for, as a sentence fragment a person can read. */
export const CRITERION_LABELS: Record<ScoreCriterion, string> = {
  EXCESS_LATE: 'Late arrivals past the allowance',
  UNAUTHORIZED_ABSENCE: 'Unauthorised absences',
  OUT_OF_POLICY_REQUEST: 'Requests filed outside the notice policy',
  MISSING_HANDOVER: 'Leave with no handover (disabled)',
  UNAPPROVED_LEAVE: 'Refused leave taken anyway',
};

/** What one of each is called, for the count field: "Unauthorised absences (20 points each)". */
export const COUNT_LABELS: Record<ScoreCriterion, string> = {
  EXCESS_LATE: 'Late arrivals past the allowance',
  UNAUTHORIZED_ABSENCE: 'Unauthorised absences',
  OUT_OF_POLICY_REQUEST: 'Requests outside the notice policy',
  MISSING_HANDOVER: 'Leaves with no handover',
  UNAPPROVED_LEAVE: 'Refused leaves taken',
};

/** `−20`, or `0` for nothing: deductions are shown as what they take off. */
export function deductionLabel(points: number): string {
  return points === 0 ? '0' : `−${String(points)}`;
}
