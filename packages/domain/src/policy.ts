import type {
  CorrectionStatus,
  FilePurpose,
  IsoDate,
  LeaveStatus,
  ReviewState,
  Role,
} from '@repo/types';

export interface Actor {
  id: string;
  role: Role;
  departmentId: string | null;
  leadsDepartmentId: string | null;
  /** An administration login, not a person: it never applies for leave or corrections. */
  isSystemAccount?: boolean;
}

export interface Subject {
  id: string;
  role: Role;
  departmentId: string | null;
}

export const LEVEL: Record<Role, number> = { EMPLOYEE: 0, HR: 1, ADMIN: 2, OWNER: 3 };
export const levelOf = (s: Pick<Subject, 'role'>): number => LEVEL[s.role];

/** prototype above(): someone strictly higher, never yourself */
export const above = (a: Actor, s: Subject): boolean => a.id !== s.id && LEVEL[a.role] > levelOf(s);

/** prototype finalBy(): who makes the final decision for s */
export const finalBy = (s: Pick<Subject, 'role'>): 'HR' | 'Admin' | 'Owner' =>
  (['HR', 'Admin', 'Owner', 'Owner'] as const)[levelOf(s)] ?? 'Owner';

export const canManage = (a: Pick<Actor, 'role'>): boolean => a.role !== 'EMPLOYEE'; // canManage/isHR
export const canAssignLeads = (a: Pick<Actor, 'role'>): boolean =>
  a.role === 'ADMIN' || a.role === 'OWNER'; // canLead
export const isLead = (a: Pick<Actor, 'leadsDepartmentId'>): boolean =>
  a.leadsDepartmentId !== null;
export const isLeadOf = (a: Actor, s: Subject): boolean =>
  a.leadsDepartmentId !== null && a.id !== s.id && s.departmentId === a.leadsDepartmentId;
export const canApplyLeave = (a: Pick<Actor, 'role' | 'isSystemAccount'>): boolean =>
  a.role !== 'OWNER' && !a.isSystemAccount; // canApply
export const canRequestCorrections = (a: Pick<Actor, 'role' | 'isSystemAccount'>): boolean =>
  a.role !== 'OWNER' && !a.isSystemAccount; // hasFix for oneself
export const hasCorrections = (p: Pick<Subject, 'role'>): boolean => p.role !== 'OWNER'; // hasFix
export const hasAward = hasCorrections; // award.js:19
export const canSeeTeamAttendance = (a: Actor): boolean => canManage(a) || isLead(a);
export const canSeeLeaveQueue = canSeeTeamAttendance;
export const canEditOfficeTime = canManage;
export const canEditLeaveRules = canManage; // canRules: rules and leave categories
/** canAdjust: change one person's allocated days or give them a category */
export const canAdjustLeave = (a: Actor, s: Subject): boolean => canManage(a) && above(a, s);
export const canViewMembers = canManage; // canSeePeople
export const canAddMember = canManage;
export const canEditMember = (a: Actor, s: Subject): boolean =>
  canManage(a) && (a.id === s.id || above(a, s)); // canEdit
/** accessChoices (people.js): only the Owner makes someone Admin; nobody sets their own. */
export const accessChoices = (
  a: Pick<Actor, 'id' | 'role'>,
  s: Pick<Subject, 'id' | 'role'>,
): Role[] =>
  a.id === s.id || s.role === 'OWNER'
    ? []
    : a.role === 'OWNER'
      ? ['EMPLOYEE', 'HR', 'ADMIN']
      : a.role === 'ADMIN' && s.role !== 'ADMIN'
        ? ['EMPLOYEE', 'HR']
        : [];
/** Someone above can set a last working day; not for oneself or the Owner. */
export const canOffboard = (a: Actor, s: Subject): boolean =>
  canEditMember(a, s) && a.id !== s.id && s.role !== 'OWNER';
export const employmentLocked = (a: Pick<Actor, 'id'>, s: Pick<Subject, 'id' | 'role'>): boolean =>
  a.id === s.id || s.role === 'OWNER'; // typeLocked
/** attendance month, leave history, balances */
export const canViewPersonRecords = (a: Actor, s: Subject): boolean =>
  a.id === s.id || canManage(a) || isLeadOf(a, s);
export const canManageEvents = canManage;
export const canManageHolidays = canManage; // screens.js:143 isHR
export const canSeeLeaveDetailsOnCalendar = (a: Actor, ownerId: string): boolean =>
  canManage(a) || a.id === ownerId;
/** attExcNote, policyCell */
export const canSeeExceptionNote = (a: Actor, s: Subject): boolean => canManage(a) && a.id !== s.id;

/** data.js:55 */
export const firstStatus = (
  requester: Subject,
  leadOfRequesterDept: Subject | null,
): 'PENDING_MANAGER' | 'PENDING_FINAL' =>
  leadOfRequesterDept &&
  leadOfRequesterDept.id !== requester.id &&
  leadOfRequesterDept.role !== 'OWNER'
    ? 'PENDING_MANAGER'
    : 'PENDING_FINAL';

/** canDecide */
export function canDecideLeave(
  a: Actor,
  r: { userId: string; status: LeaveStatus },
  requester: Subject,
): boolean {
  if (r.userId === a.id) return false;
  if (r.status === 'PENDING_FINAL') return above(a, requester);
  if (r.status === 'PENDING_MANAGER') return isLeadOf(a, requester);
  return false;
}

/** leave.js:61-62: own pending or approved leave, until its first day (that day included). */
export const canWithdrawLeave = (
  a: Actor,
  r: { userId: string; status: LeaveStatus; from: IsoDate },
  today: IsoDate,
): boolean =>
  r.userId === a.id &&
  (r.status === 'PENDING_MANAGER' || r.status === 'PENDING_FINAL' || r.status === 'APPROVED') &&
  r.from >= today;

export const canAskReview = (
  a: Actor,
  r: { userId: string; status: LeaveStatus; reviewState: ReviewState | null },
): boolean =>
  r.userId === a.id &&
  r.status === 'REJECTED' &&
  (r.reviewState === null || r.reviewState === 'REOPENED'); // leave.js:76: again after a reopen

export const canKeepOrReopen = (
  a: Actor,
  r: { status: LeaveStatus; reviewState: ReviewState | null },
  requester: Subject,
): boolean => r.status === 'REJECTED' && r.reviewState === 'REQUESTED' && above(a, requester);

/** canExcuse */
export const canExcuseLeave = (
  a: Actor,
  r: { excusedAt: string | null },
  requester: Subject,
  breakCount: number,
): boolean => canManage(a) && above(a, requester) && r.excusedAt === null && breakCount > 0;

export const canViewLeaveRequest = (a: Actor, r: { userId: string }, requester: Subject): boolean =>
  r.userId === a.id || canManage(a) || isLeadOf(a, requester);

/**
 * The request details page and its team availability (`team/<id>`): HR-family, or the lead of
 * the requester's department. Employees have no team page (app.js:26-27) and see colleagues'
 * whereabouts only, never their leave (home.js:4).
 */
export const canOpenLeaveRequest = (a: Actor, requester: Subject): boolean =>
  canManage(a) || (a.leadsDepartmentId !== null && a.leadsDepartmentId === requester.departmentId);

/** canReview */
export const canReviewCorrection = (
  a: Actor,
  c: { status: CorrectionStatus },
  requester: Subject,
): boolean => c.status === 'PENDING' && above(a, requester);

/** canAttExcuse */
export const canMarkAttendanceException = (
  a: Actor,
  s: Subject,
  excusable: boolean,
  alreadyExcused: boolean,
): boolean => canManage(a) && above(a, s) && !alreadyExcused && excusable;

export function canReadFile(
  a: Actor,
  f: { purpose: FilePurpose; subject: Subject; uploadedById: string },
  ctx: { canViewLinkedLeave?: boolean },
): boolean {
  switch (f.purpose) {
    case 'AVATAR':
      return true;
    case 'LEAVE_ATTACHMENT':
      return ctx.canViewLinkedLeave === true;
    case 'MEDICAL_CERTIFICATE':
      // Uploaded before January 2027 under "Only authorized HR staff can open it." Newer
      // certificates are LEAVE_ATTACHMENT files, which the line manager can open too.
      return canManage(a) && above(a, f.subject);
    case 'CORRECTION_EVIDENCE':
      return a.id === f.subject.id || (canManage(a) && above(a, f.subject));
    case 'ATTENDANCE_EXCEPTION_EVIDENCE':
    case 'LEAVE_EXCEPTION_EVIDENCE':
      return canSeeExceptionNote(a, f.subject);
  }
}
