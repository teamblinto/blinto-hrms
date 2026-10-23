import type { AudienceScope, NotificationCategory, NotificationType } from '../../database/enums';

/**
 * Domain events, emitted by the feature services and consumed here.
 *
 * The point of the indirection is that `leave.service.ts` must not know a bell exists.
 * It announces that a request was submitted; whether that is worth telling anyone, and
 * whom, is decided in one place instead of being spread across every service that
 * happens to change something.
 *
 * Events are emitted *after* the surrounding transaction commits. Emitting inside one
 * would let a rolled-back leave request still notify HR that it exists.
 */
export const NotificationEvent = {
  LEAVE_REQUESTED: 'notify.leave.requested',
  LEAVE_DECIDED: 'notify.leave.decided',
  LEAVE_CANCELLED: 'notify.leave.cancelled',
  LEAVE_CANCELLATION_REQUESTED: 'notify.leave.cancellation.requested',
  LEAVE_CANCELLATION_DECIDED: 'notify.leave.cancellation.decided',
  LEAVE_SUBMITTED: 'notify.leave.submitted',
  LEAVE_CHANGE_PROPOSED: 'notify.leave.change.proposed',
  LEAVE_CHANGE_ANSWERED: 'notify.leave.change.answered',
  ANNOUNCEMENT_PUBLISHED: 'notify.announcement.published',
  ANNOUNCEMENT_SCHEDULED: 'notify.announcement.scheduled',
  EVENT_CREATED: 'notify.event.created',
  EVENT_CANCELLED: 'notify.event.cancelled',
  HOLIDAY_DECLARED: 'notify.holiday.declared',
  ATTENDANCE_CLOCKED: 'notify.attendance.clocked',
  EMPLOYEE_JOINED: 'notify.employee.joined',
  SIGNUP_REQUESTED: 'notify.signup.requested',
} as const;

/** Other members of the employee's team away on the same dates, as counts. */
export interface LeaveTeamConflictSummary {
  teamName: string;
  approvedCount: number;
  pendingCount: number;
  /** The coordination warning, when somebody is already approved. */
  message: string | null;
}

export interface LeaveRequestedEvent {
  requestId: string;
  userId: string;
  employeeName: string;
  leaveTypeName: string;
  startDate: string;
  endDate: string;
  requestedDays: number;
  /** Absent on older emitters; null when nobody else in the team is away. */
  teamConflict?: LeaveTeamConflictSummary | null;
}

/**
 * The employee's own receipt for a request they just filed.
 *
 * Every request now waits for HR, and saying so in the bell -- with the balance it is
 * expected to come out of, and any team conflict -- is what stops "submitted" being read as
 * "approved".
 */
export interface LeaveSubmittedEvent {
  requestId: string;
  userId: string;
  leaveTypeName: string;
  startDate: string;
  endDate: string;
  requestedDays: number;
  chargedLeaveTypeName: string;
  teamConflict: LeaveTeamConflictSummary | null;
}

/** A manager suggested different dates, and the employee has to answer. */
export interface LeaveChangeProposedEvent {
  requestId: string;
  userId: string;
  proposerId: string;
  proposerName: string;
  leaveTypeName: string;
  /** `CHANGE`: the dates below are the suggestion. `CANCEL`: they are the leave itself. */
  kind: 'CHANGE' | 'CANCEL';
  startDate: string;
  endDate: string;
  note: string | null;
}

/** The employee answered the manager's suggestion. */
export interface LeaveChangeAnsweredEvent {
  requestId: string;
  userId: string;
  employeeName: string;
  proposerId: string;
  leaveTypeName: string;
  kind: 'CHANGE' | 'CANCEL';
  startDate: string;
  endDate: string;
  accepted: boolean;
}

export interface LeaveDecidedEvent {
  requestId: string;
  userId: string;
  leaveTypeName: string;
  startDate: string;
  endDate: string;
  approved: boolean;
  reviewerId: string;
  reviewerName: string;
  comment?: string | null;
  /** Set when a half day was paid from a different balance than the employee was shown. */
  deductionNote?: string | null;
}

export interface LeaveCancelledEvent {
  requestId: string;
  userId: string;
  employeeName: string;
  leaveTypeName: string;
  startDate: string;
  endDate: string;
  /** Whether it had been granted: cancelling leave reads differently from withdrawing a request. */
  wasApproved: boolean;
}

/** Somebody wants approved leave undone, and it is waiting on HR. */
export interface LeaveCancellationRequestedEvent {
  requestId: string;
  userId: string;
  employeeName: string;
  leaveTypeName: string;
  startDate: string;
  endDate: string;
  requestedDays: number;
  reason: string | null;
}

export interface LeaveCancellationDecidedEvent {
  requestId: string;
  userId: string;
  leaveTypeName: string;
  startDate: string;
  endDate: string;
  /** True when the leave was cancelled, false when the ask was refused. */
  approved: boolean;
  reviewerId: string;
  reviewerName: string;
  comment?: string | null;
}

export interface AnnouncementEvent {
  announcementId: string;
  title: string;
  summary: string;
  audienceScope: AudienceScope;
  departmentId: string | null;
  actorUserId: string;
  /** Only on a scheduled announcement: when it will actually go out. */
  publishAt?: string;
}

export interface CompanyEventEvent {
  eventId: string;
  title: string;
  startDate: string;
  visibilityScope: AudienceScope;
  departmentId: string | null;
  actorUserId: string;
}

export interface HolidayDeclaredEvent {
  holidayId: string;
  name: string;
  holidayDate: string;
  actorUserId: string;
}

export interface AttendanceClockedEvent {
  userId: string;
  employeeName: string;
  /** `IN` or `OUT`; the wording and the icon differ but the audience does not. */
  direction: 'IN' | 'OUT';
  at: string;
  /** Arrival classification, present on a clock-in only. */
  status?: string;
}

/**
 * A Google signup awaiting approval.
 *
 * There is no actor: the person is not an account yet in any sense that matters, so the
 * notification carries their name as text rather than as a link to a profile that would
 * disappear the moment the signup is rejected.
 */
export interface SignupRequestedEvent {
  userId: string;
  fullName: string;
  email: string;
}

export interface EmployeeJoinedEvent {
  userId: string;
  employeeName: string;
  /**
   * The company's own identifier, which is what the notification shows.
   *
   * Empty string when the account has none -- only possible for the seeded administrator,
   * which nobody is notified about anyway.
   */
  employeeId: string;
}

/** What a resolved notification looks like by the time it is written. */
export interface NotificationDraft {
  category: NotificationCategory;
  type: NotificationType;
  title: string;
  body?: string | null;
  entityType?: string | null;
  entityId?: string | null;
  actorUserId?: string | null;
  recipientIds: string[];
}
