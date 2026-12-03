import type { EmploymentType, IsoDate } from './common';
import type { BalanceType } from './leave';

export interface LeaveRules {
  entitlement: Record<BalanceType, number>;
  trial: Record<'PROBATION' | 'INTERN', number>;
  notice: { ANNUAL: number; CASUAL: number; WEDDING: number };
  sickFree: number;
  sickCert: number;
  maxAnnualAtOnce: number;
  maxCasualPerMonth: number;
  maxCasualInRow: number;
}

export interface LeaveRuleChange {
  id: string;
  rule: string;
  before: string;
  after: string;
  changedByName: string;
  date: IsoDate;
  isNote: boolean;
}

export interface LeaveRulesView {
  version: number;
  rules: LeaveRules;
  notes: string[];
  changes: LeaveRuleChange[];
  peopleCounts: Record<EmploymentType, number>;
  canEdit: boolean;
}

export interface SaveLeaveRulesRequest {
  rules: LeaveRules;
  notes: string[];
}

export const LEAVE_OVERLAP_MESSAGE =
  'One of your team members is already on leave on your selected date. Please coordinate with your team before submitting your request.';
