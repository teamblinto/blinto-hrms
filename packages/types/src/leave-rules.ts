import type { EmploymentType, IsoDate } from './common';
import type { LeaveCategory, LeaveType } from './leave';

/** Limits and allowances. Yearly days live on the leave categories. */
export interface LeaveRules {
  trial: Record<'PROBATION' | 'INTERN', number>;
  notice: { ANNUAL: number; CASUAL: number; WEDDING: number };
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
  categories: LeaveCategoryView[];
  scheduled: ScheduledLeaveChange[];
}

export interface LeaveCategoryView extends LeaveCategory {
  people: number; // people HR added, for a category only they can use
}

/** A rule or category change waiting for its date. */
export interface ScheduledLeaveChange {
  id: string;
  text: string;
  startsOn: IsoDate;
  setByName: string;
  setOn: IsoDate;
}

export interface SaveLeaveRulesRequest {
  rules: LeaveRules;
  notes: string[];
  startsOn: IsoDate | null; // null = immediately
}

export interface SaveLeaveCategoryRequest {
  name: string;
  days: number;
  per: LeaveCategory['per'];
  count: LeaveCategory['count'];
  employmentTypes: EmploymentType[];
  monthsOfService: number;
  assignedOnly: boolean;
  startsOn: IsoDate | null;
}

export interface SetLeaveCategoryPeopleRequest {
  userIds: string[];
}

export interface SetPersonCategoriesRequest {
  types: LeaveType[];
}

export const LEAVE_OVERLAP_MESSAGE =
  'One of your team members is already on leave on your selected date. Please coordinate with your team before submitting your request.';
