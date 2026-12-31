import type { AttendanceDay } from './attendance';
import type { EmploymentType, IsoDate, PersonRef } from './common';
import type { FileRef } from './files';

/** A leave category's code, or `UNPAID_LEAVE`. HR adds categories, so the list is data. */
export type LeaveType = string;
/** Leave without pay: always there, never a category HR edits. */
export const UNPAID_LEAVE = 'UNPAID';
export const UNPAID_LEAVE_NAME = 'Leave without pay';
/** Annual, casual and sick leave keep their name and rules; only their days and service change. */
export const CORE_LEAVE_TYPES = ['ANNUAL', 'CASUAL', 'SICK'] as const;
/** The code of a category with a yearly balance. */
export type BalanceType = LeaveType;

export interface LeaveCategory {
  code: LeaveType;
  name: string; // 'Annual'
  days: number;
  per: 'YEAR' | 'EVENT'; // a yearly balance, or a number of days each time
  count: 'WORK' | 'ALL'; // ALL counts weekends and holidays too
  employmentTypes: EmploymentType[];
  monthsOfService: number;
  assignedOnly: boolean; // only people HR adds can use it
  core: boolean;
  active: boolean;
}

/** Where a request's days come from, e.g. { SICK: 1, CASUAL: 2, UNPAID: 1 }. */
export type LeaveSplit = Record<LeaveType, number>;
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
  typeName: string; // 'Annual', or 'Leave without pay'
  from: IsoDate;
  to: IsoDate;
  half: Half | null;
  days: number;
  splitText: string; // "Paid from 1 sick + 2 casual, 1 without pay"; '' when its own balance covers it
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
  /** The line manager confirms the handover before approving. */
  handoverCheck: {
    show: boolean; // the request has a line manager step
    confirmedByName: string | null;
    confirmedOn: IsoDate | null;
    note: PolicyCall | null; // who still has to confirm, when nobody has
  };
  attachment: FileRef | null;
  certificate: FileRef | null; // requests from before January 2027 only; only when canReadFile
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
  name: string;
  total: number; // with the carried days
  carried: number; // unused days from last year
  used: number;
  booked: number;
  pending: number;
  left: number;
  over: number;
}

/** Everyone starts at 100, before their first request of the year. */
export interface LeaveScoreValue {
  score: number;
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
  types: LeaveTypeOption[]; // what this person can apply for, in order
  events: { type: LeaveType; name: string; days: number }[]; // "Other leave you can take"
  planned: PlannedBalanceChange[]; // changes HR scheduled for later
  hasManagerStep: boolean; // the line manager approves first
}

export interface LeaveTypeOption {
  type: LeaveType;
  name: string;
  half: boolean; // can be taken as a half day
  everyDay: boolean; // counts weekends and holidays too
}

export interface PlannedBalanceChange {
  type: LeaveType;
  name: string;
  before: number;
  after: number;
  startsOn: IsoDate;
}

/** One change HR made to a person's allocated days. */
export interface BalanceChange {
  id: string;
  person: PersonRef;
  type: LeaveType;
  name: string;
  before: number;
  after: number;
  startsOn: IsoDate;
  reason: string;
  changedByName: string;
  changedOn: IsoDate;
  state: 'IN_EFFECT' | 'SCHEDULED' | 'REMOVED';
  canRemove: boolean;
}

/** A category given each time it is needed. */
export interface EventBalance {
  type: LeaveType;
  name: string;
  days: number;
  used: number;
}

export interface EmployeeBalance {
  person: PersonRef;
  balances: BalanceRow[];
  events: EventBalance[];
  canAdjust: boolean;
}

/** "Employee leave balances" and "Balance changes" (balancesPage). */
export interface LeaveBalancesResponse {
  year: number;
  categories: LeaveCategory[]; // the ones that are on
  people: EmployeeBalance[];
  changes: BalanceChange[]; // newest first
}

export interface OwnDays {
  own: number; // days HR added to (or took from) this person
  nextYear: number; // allocated days on January 1
  next: { days: number; startsOn: IsoDate } | null;
}

export interface CategoryChoice {
  type: LeaveType;
  name: string;
  summary: string;
  added: boolean;
}

/** One person's balances (balancePerson). */
export interface PersonBalance {
  person: PersonRef;
  year: number;
  balances: (BalanceRow & OwnDays)[];
  events: (EventBalance & OwnDays & { addedByHr: boolean })[];
  changes: BalanceChange[];
  canAdjust: boolean;
  note: string | null; // who can change it, when the caller can't
  usable: string[]; // names of what the person can already use
  choices: CategoryChoice[]; // categories HR can add for this person
}

export interface AdjustBalanceRequest {
  type: LeaveType;
  total: number; // the new allocated days
  startsOn: IsoDate | null;
  reason: string;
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
}

export interface LeaveDraft extends LeaveDraftInput {
  id: string;
  attachment: FileRef | null;
}

export interface LeavePreviewRequest {
  type: LeaveType | null;
  half: Half | null;
  from: IsoDate | null;
  to: IsoDate | null;
  urgency: Urgency;
  hasAttachment?: boolean;
}

export interface LeavePreview {
  strip: {
    daysSelected: number;
    weekendDays: number | null; // null when every calendar day counts
    publicHolidays: number | null;
    leaveDays: number;
    daysWithoutPay: number;
    leftAfter: number | null;
    leftAfterLabel: string;
  } | null;
  holidaysNote: string; // "Not counted: Victory Day (Dec 16)." or ''
  calls: PolicyCall[]; // leaveCheck() calls in order (leave.js:33-46)
  needsCertificate: boolean; // the attachment is required and must be the medical certificate
  hasDatesWarning: boolean; // form class "datewarn"
  sendTo: string; // lead full name or finalBy label
  summary: {
    days: number;
    splitText: string;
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
  sentTo: string;
}

/** approve: note or exception reason */
export interface DecideLeaveRequest {
  note: string | null;
  /** Required from the line manager: "I confirm that … has handed over all their work". */
  handoverConfirmed?: boolean;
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
  typeName: string;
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
