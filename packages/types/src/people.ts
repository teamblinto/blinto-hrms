import type { EmploymentType, IsoDate, PersonRef } from './common';

export interface MemberListItem extends PersonRef {
  lineManager: PersonRef | null; // lead of the department; null when none or when it is the person
  canEdit: boolean; // canEditMember(actor, this)
}

export interface EmploymentChangeInfo {
  fromType: EmploymentType;
  toType: EmploymentType;
  changedByName: string;
  effectiveOn: IsoDate;
}

export interface MemberDetail extends PersonRef {
  email: string;
  phone: string | null;
  employmentTypeSince: IsoDate;
  lineManager: PersonRef | null;
  isLead: boolean; // leads their department → Department field disabled
  lastEmploymentChange: EmploymentChangeInfo | null; // "Last changed by X on D: A to B."
  canEdit: boolean;
  employmentLocked: boolean; // employmentLocked(actor, this)
}

export interface CreateMemberRequest {
  fullName: string;
  email: string;
  phone: string | null;
  jobTitle: string;
  departmentId: string;
  employmentType: EmploymentType;
  joinedOn: IsoDate;
  trialEndsOn: IsoDate | null;
}

export interface UpdateMemberRequest {
  fullName: string;
  email: string;
  phone: string | null;
  jobTitle: string;
  departmentId: string;
  /** Ignored by the server when employment is locked for the actor. */
  employmentType?: EmploymentType;
  joinedOn?: IsoDate;
  trialEndsOn?: IsoDate | null;
}

export interface DepartmentRow {
  id: string;
  name: string;
  lead: PersonRef | null;
  memberCount: number; // active staff of the department excluding the lead (people.js:46)
  leadCandidates: PersonRef[]; // §7.13; [] unless canAssignLeads; [] → "No other full time member"
  pendingManagerCount: number; // PENDING_MANAGER requests from this department (lead dialog info line)
}

export interface AssignLeadRequest {
  userId: string;
}

export interface UpdateProfileRequest {
  fullName: string;
  phone: string | null;
}
