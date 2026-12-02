// Legacy integration shapes. Field names, nesting and JSON types are frozen (SPEC §4.8).

export interface PersonSummary {
  id: string;
  employeeId: string | null;
  employeeCode: string | null;
  firstName: string;
  lastName: string;
  fullName: string;
  designation: string | null;
  department: string | null;
  avatarUrl: string | null;
}

export const SCORE_CRITERIA = {
  ATTENDANCE: ['EXCESS_LATE', 'UNAUTHORIZED_ABSENCE'],
  LEAVE: ['OUT_OF_POLICY_REQUEST', 'MISSING_HANDOVER', 'UNAPPROVED_LEAVE'],
} as const;

export type AttendanceScoreCriterion = (typeof SCORE_CRITERIA.ATTENDANCE)[number];
export type LeaveScoreCriterion = (typeof SCORE_CRITERIA.LEAVE)[number];

export interface ScoreCriterionLine<C extends string = string> {
  criterion: C;
  calculatedDeduction: number;
  deduction: number;
  calculatedCount: number;
  count: number;
  pointsEach: number;
  adjusted: boolean;
}

export interface AttendanceScore {
  employee: PersonSummary;
  month: string;
  score: number;
  calculatedScore: number;
  adjusted: boolean;
  criteria: ScoreCriterionLine<AttendanceScoreCriterion>[];
  lateCount: number;
  excessLateCount: number;
  unauthorizedAbsenceCount: number;
  freeLateAllowance: number;
  countedFrom: string;
}

export interface LeaveScore {
  employee: PersonSummary;
  month: string;
  score: number;
  calculatedScore: number;
  adjusted: boolean;
  criteria: ScoreCriterionLine<LeaveScoreCriterion>[];
  outOfPolicyRequestCount: number;
  missingHandoverCount: number;
  unapprovedLeaveCount: number;
  approvedDays: number;
}
