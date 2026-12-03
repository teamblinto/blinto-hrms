import type { AttendanceDay } from './attendance';
import type { IsoDate, PersonRef } from './common';
import type { FileRef } from './files';

export const LEAVE_TYPES = [
  'ANNUAL',
  'CASUAL',
  'SICK',
  'MATERNITY',
  'PATERNITY',
  'BEREAVEMENT',
  'WEDDING',
  'UNPAID',
] as const;
export type LeaveType = (typeof LEAVE_TYPES)[number];
export type BalanceType = 'ANNUAL' | 'CASUAL' | 'SICK';
export type LeaveStatus =
  'DRAFT' | 'PENDING_MANAGER' | 'PENDING_FINAL' | 'APPROVED' | 'REJECTED' | 'WITHDRAWN';
export type Urgency = 'REGULAR' | 'EMERGENCY' | 'SICKNESS';
export type Half = 'AM' | 'PM';
export type ReviewState = 'REQUESTED' | 'KEPT' | 'REOPENED';
export type CallKind = 'ok' | 'info' | 'warn' | 'bad';

export interface PolicyCall {
  kind: CallKind;
  text: string;
}

/** policyCell (leave.js:64-70) */
export interface PolicyCell {
  state: 'NONE' | 'FOLLOWED' | 'EXCEPTION' | 'BROKE'; // NONE = withdrawn
  breaks: string[];
  exceptionNote: string | null; // "Allowed by {name} ({file}): {reason}" or "Allowed by HR."
  exceptionEvidence: FileRef | null;
  canExcuse: boolean;
}

export interface LeaveRequestItem {
  id: string;
  person: PersonRef;
  type: LeaveType;
  from: IsoDate;
  to: IsoDate;
  half: Half | null;
  days: number;
  urgency: Urgency;
  status: LeaveStatus;
  statusText: string; // §7.11
  appliedOn: IsoDate | null;
  reason: string;
  reviewState: ReviewState | null;
  autoApproved: boolean;
  finalNote: string | null;
  managerNote: string | null;
  openChecksCount: number; // pending requests: non-info checks ("N to review"); 0 otherwise
  policy: PolicyCell;
  canDecide: boolean;
  canWithdraw: boolean;
  canAskReview: boolean;
  canKeepOrReopen: boolean;
  rank: number; // queue sort (leave.js:86): 0 decide, 0.5 review for me, 1 pending, 2 other
}

export interface ApprovalStep {
  person: PersonRef | null;
  placeholder: string | null;
  role: 'Line manager' | 'Final decision';
  chip: string;
  chipKind: 'ok' | 'warn' | 'bad' | 'neutral';
}

export interface AvailabilityRow {
  person: PersonRef;
  state: 'ON_LEAVE' | 'PENDING' | 'AVAILABLE';
  detail: string;
}

export interface LeaveRequestDetail extends LeaveRequestItem {
  handover: string | null;
  attachment: FileRef | null;
  certificate: FileRef | null; // only when canReadFile
  notCounted: string; // notCounted(), '' when none
  checks: PolicyCall[]; // checks(); empty → UI shows ok "Notice, balance and team coverage are within policy."
  availability: {
    title: string;
    summary: PolicyCall | null;
    rows: AvailabilityRow[];
    short: boolean;
  }; // teamAvailability(r, short)
  approvals: {
    auto: boolean;
    autoText: string | null;
    manager: ApprovalStep | null;
    final: ApprovalStep;
    managerNoteLine: string | null;
    byManager: boolean;
  };
  decisionInfo: string | null; // leave.js:124 info line when the actor cannot decide
  finalByLabel: 'HR' | 'Admin' | 'Owner';
  isManagerStep: boolean;
  clashNames: string[]; // approved overlaps for the approve dialog
  approveNeedsReason: boolean; // non-info checks exist → "Exception reason" required
  approveReasonHelp: string | null; // "N policy check(s) need(s) a recorded reason."
  balances: BalanceRow[]; // "Leave summary" card
  balanceKind: 'YEARLY' | 'TRIAL';
  personToday: AttendanceDay; // clock chip on the profile card
}

export interface BalanceRow {
  type: BalanceType;
  total: number;
  used: number;
  booked: number;
  pending: number;
  left: number;
  over: number;
}

/** null → "No data" / "N/A" */
export interface LeaveScoreValue {
  score: number | null;
  good: number;
  broke: number;
  total: number;
}

export interface LeaveOverview {
  person: PersonRef;
  year: number;
  kind: 'YEARLY' | 'TRIAL';
  balances: BalanceRow[];
  score: LeaveScoreValue;
  waiting: number;
}

export interface LeaveDraftInput {
  type: LeaveType | null;
  half: Half | null;
  from: IsoDate | null;
  to: IsoDate | null;
  urgency: Urgency;
  reason: string;
  handover: string;
  attachmentFileId: string | null;
  certificateFileId: string | null;
}

export interface LeaveDraft extends LeaveDraftInput {
  id: string;
  attachment: FileRef | null;
  certificate: FileRef | null;
}

export interface LeavePreviewRequest {
  type: LeaveType | null;
  half: Half | null;
  from: IsoDate | null;
  to: IsoDate | null;
  urgency: Urgency;
}

export interface LeavePreview {
  strip: {
    daysSelected: number;
    weekendDays: number;
    publicHolidays: number;
    leaveDays: number;
    daysWithoutPay: number;
    leftAfter: number | null;
    leftAfterLabel: string;
    overBalance: boolean;
  } | null;
  holidaysNote: string; // "Not counted: Victory Day (Dec 16)." or ''
  calls: PolicyCall[]; // leaveCheck() calls in order (leave.js:33-46)
  needsCertificate: boolean; // show the Medical certificate field
  hasDatesWarning: boolean; // form class "datewarn"
  autoApproved: boolean; // noApproval
  sendTo: string; // lead full name or finalBy label
  summary: {
    days: number;
    breakdown: { date: IsoDate; part: 'FULL' | 'AM' | 'PM' }[];
    notCounted: string;
    checks: PolicyCall[];
  } | null; // Leave summary dialog
}

export interface SubmitLeaveRequest extends LeaveDraftInput {
  type: LeaveType;
  from: IsoDate;
  to: IsoDate;
}

export interface SubmitLeaveResponse {
  request: LeaveRequestItem;
  autoApproved: boolean;
  sentTo: string;
}

/** approve: note or exception reason */
export interface DecideLeaveRequest {
  note: string | null;
}

export interface RejectLeaveRequest {
  reason: string;
}

export interface ExcuseLeaveRequest {
  reason: string;
  evidenceFileId?: string | null;
}

export interface TeamCalendarEntry {
  id: string;
  person: PersonRef;
  type: LeaveType;
  status: LeaveStatus;
  from: IsoDate;
  to: IsoDate;
  half: Half | null;
}

export interface LeaveQueueResponse {
  items: LeaveRequestItem[];
  pills: { label: string; value: number }[]; // §7.11 "Queue page"
  statusOptions: string[]; // status filter options (leave.js:90)
}
