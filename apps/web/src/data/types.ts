/**
 * Domain shapes for the HRMS screens. Everything the UI renders flows through
 * these types, so swapping the mock repository for real endpoints later only
 * requires a new implementation of `src/data/repository.ts`.
 */

import type { Permission } from '@repo/types';

export type Role = 'employee' | 'hr' | 'admin';

/**
 * Where somebody is right now, on the workforce board.
 *
 * All four states the server distinguishes, which it did not used to be. This was only
 * "clocked-in" or "on-leave", and everything that was not leave collapsed into clocked in --
 * so a colleague who had not come in at all, and one who had already gone home, both showed
 * a green "Clocked in" tag. Saying who is here is the board's one job.
 */
export type AttendanceState = 'clocked-in' | 'clocked-out' | 'on-leave' | 'not-started';

export type LeaveKind = 'annual' | 'sick' | 'personal' | 'casual' | 'compensatory' | 'maternity';

/**
 * What became of a leave request.
 *
 * `withdrawn` is the employee taking their own request back, and it is deliberately not
 * `rejected`: one is a decision somebody made about them, the other is a decision they made
 * themselves, and showing the first when the second happened misrepresents the record to
 * everybody who reads it afterwards.
 */
export type RequestStatus =
  'approved' | 'pending' | 'cancellation-requested' | 'rejected' | 'withdrawn';

export type PayrollStatus = 'approved' | 'pending' | 'on-hold';

/**
 * The four things the calendar plots, matching what the server actually returns.
 *
 * The Figma legend separates "Annual Leave" from "Sick Leave", but that split cannot be
 * represented honestly: five leave types are configured, so Casual or Maternity leave
 * would have no legend entry, and the leave type is deliberately hidden from colleagues
 * anyway. One `leave` kind carries the leave type's own colour instead, which keeps the
 * types visually distinct for the managers allowed to tell them apart.
 */
export type CalendarEventKind =
  | 'leave'
  | 'holiday'
  | 'company-event'
  | 'anniversary'
  /**
   * A non-working day, derived from the working days on the attendance policy in force.
   *
   * Rendered as a shaded cell rather than a chip: it recurs every week, so a chip would
   * crowd out the entries somebody is scanning the month for.
   */
  | 'weekend';

export interface Person {
  id: string;
  name: string;
  title: string;
  /** Absent when the design falls back to an initials avatar. */
  avatarUrl?: string;
}

export interface CurrentUser extends Person {
  role: Role;
  employeeId: string;
  /**
   * Carried separately from the combined `name` because the API takes them separately, and
   * splitting a full name back apart on the client guesses wrong the moment somebody has two
   * given names or none.
   */
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  department: string;
  /**
   * Who signs off this person's leave.
   *
   * Null means nobody has been named and it falls to HR; equal to their own id means they
   * were appointed their own manager and approve their own requests.
   */
  managerUserId: string | null;
  managerName: string | null;
  shiftStart: string;
  /** True until the seeded administrator's initial password has been replaced. */
  mustChangePassword: boolean;
  /** False for an account that has only ever signed in with Google. */
  hasPassword: boolean;
  /** Whether a Google account is linked. Both can be true; at least one always is. */
  hasGoogle: boolean;
  /** Whether shift reminders reach this person on Telegram. Connecting is the opt-in. */
  telegramLinked: boolean;
  /** The connected account's @username, when Telegram exposes one. Display only. */
  telegramUsername: string | null;
  /**
   * Everything this person may do, already resolved by the server from their role and
   * their overrides. Screens ask `can(user, permission)` and never reason about the role,
   * because two people with the same role can hold different lists.
   */
  permissions: readonly Permission[];
}

/**
 * How a year's entitlement was worked out, for a leave type that is earned rather than
 * granted outright.
 *
 * The figures come from the server and are nobody's to set: HR chooses how many office
 * working days earn a day, and the rest follows from the employee's eligible period.
 * Present so a prorated figure can be explained -- "9 days" always invites the question of
 * why it is not the full year.
 */
export interface LeaveEntitlementBreakdown {
  /** The first day this employee could earn against, or null if they never could. */
  eligibleFrom: string | null;
  /** Office working days between that date and the end of the leave year. */
  eligibleWorkingDays: number;
  /** Office working days that earn one day of leave. */
  perDays: number;
  /** Whether this is a part year, because eligibility began after the year did. */
  prorated: boolean;
}

export interface LeaveBalance {
  kind: LeaveKind;
  label: string;
  /**
   * Days still available. This is the large figure the design shows -- the Employee
   * Details panel reads "13/15" beside "Used 2", so the numerator is what is left, not
   * what has been taken.
   */
  remaining: number;
  /** Days consumed by approved leave. Only this reduces `remaining`. */
  used: number;
  /** Days in requests still awaiting a decision. Shown, but not yet deducted. */
  pending?: number;
  total: number;
  /** Colour for the progress bar fill, supplied by the leave type. */
  accent: string;
  /** Set only when the type is earned rather than granted. */
  entitlement?: LeaveEntitlementBreakdown | null;
}

export interface WorkforceMember extends Person {
  state: AttendanceState;
  /** Clock-in time for present staff, leave label for absentees. */
  detail: string;
}

/**
 * One row of the recent-attendance tables. Every field is display-ready.
 *
 * `dateLabel`, not `date`: these are formatted strings, not values to format again. The
 * dashboard card ran a date formatter over the old `date` field and rendered "Invalid Date"
 * for every row, which a name like this one makes obvious rather than plausible.
 */
export interface WorkingDay {
  weekday: string;
  /** Already formatted, e.g. "Jun 30". */
  dateLabel: string;
  /** The underlying `YYYY-MM-DD`, for keys and anything that needs to compare days. */
  isoDate: string;
  clockIn: string;
  clockOut: string;
  status: 'Present' | 'Absent' | 'Leave';
}

/**
 * How today's arrival was judged against the shift policy.
 *
 * Three verdicts rather than the on-time-or-late pair this replaces, because the policy has
 * three and the missing one was the grace period. Somebody who arrived inside it was shown
 * "On Time" while HR's own panel did not list them as late either -- true, but it left the
 * grace period invisible to the only person it was granted to.
 *
 * `unknown` is for a day with no verdict on it: a clock-in on a record too old to carry the
 * policy version it was judged against. The badge stays neutral there rather than guessing,
 * since the previous shape had no way to say "no idea" and defaulted such a day to "Late".
 */
export type ArrivalVerdict = 'on-time' | 'grace' | 'late' | 'unknown';

export interface TodayStatus {
  workingHours: string;
  active: boolean;
  checkInAt: string | null;
  checkOutAt: string | null;
  arrival: ArrivalVerdict;
  /** Minutes past the policy's "Late after", when `arrival` is `late`. Null otherwise. */
  minutesLate: number | null;
}

export interface LeaveRequest {
  id: string;
  /**
   * Who filed it.
   *
   * Carried even on a screen that only ever shows your own, because the edit controls key
   * off it: a manager may approve or decline anybody's request but may only edit their own,
   * and a component cannot enforce that without knowing whose it is.
   */
  employeeId: string;
  /**
   * Whose request it is, by name.
   *
   * Redundant on a screen that only ever shows your own, and the whole point of one that
   * does not: the leave history lists the organisation, where a row without a name is
   * unreadable and the same detail dialog has to say who it is about.
   */
  employeeName: string;
  /** Needed to pre-select the type when editing, which the label alone cannot do. */
  leaveTypeId: string;
  kind: LeaveKind;
  label: string;
  durationDays: number;
  /** A half day is one date at 0.5 of a day. */
  durationType: 'FULL_DAY' | 'HALF_DAY';
  halfDayPeriod: 'FIRST_HALF' | 'SECOND_HALF' | null;
  /**
   * The balance the days come out of: the requested type for a full day, Casual or Annual
   * Leave for a half day. Expected while pending, final once approved.
   */
  chargedLeaveTypeName: string;
  /** What the employee was shown when they applied, when it was recorded. */
  projectedChargedLeaveTypeName: string | null;
  /** `OPEN` until the first day passes; `HISTORICAL` once the last has. */
  lockState: 'OPEN' | 'IN_PROGRESS' | 'HISTORICAL';
  /** The employee's current team, which team conflicts are judged by. */
  teamName: string | null;
  /** An HR-authorised exception to the one-approved-per-team rule. */
  capacityOverride: { authorizedBy: string | null; reason: string } | null;
  startDate: string;
  endDate: string;
  appliedOn: string;
  status: RequestStatus;
  reason: string;
  urgency: 'regular' | 'emergency';
  /**
   * What the reviewer wrote when they decided, and who they were.
   *
   * The API has sent all three of these since decisions were added; the client dropped them
   * on the floor. So a request came back marked Rejected with the reason invisible -- the one
   * thing the person who filed it needs, and the one thing the reviewer took the trouble to
   * type. It is required on a rejection precisely so that it can be read.
   */
  reviewComment: string | null;
  /** The reviewer's name, for saying who decided rather than that somebody did. */
  reviewedBy: string | null;
  /**
   * The ask to cancel this leave, once somebody has made one.
   *
   * Kept after the decision either way. A refusal that simply put the request back to
   * "approved" would leave the person who asked unsure it had been sent at all.
   */
  cancellation: {
    reason: string | null;
    outcome: 'PENDING' | 'APPROVED' | 'REFUSED';
    reviewedBy: string | null;
    comment: string | null;
  } | null;
  reviewedAt: string | null;
  /**
   * Where it stood against the notice policy when filed, and whether the policy approved it.
   *
   * `outOfPolicyReason` is the sentence to show: which rule was missed, so the employee can
   * file the next one differently rather than be told "late" and left to guess.
   */
  policyVerdict: 'IN_POLICY' | 'OUT_OF_POLICY' | 'NOT_ASSESSED';
  outOfPolicyReason: string | null;
  autoApproved: boolean;
  /** What the manager asked for -- other dates, or cancelling -- once they have asked. */
  proposal: {
    kind: 'CHANGE' | 'CANCEL';
    /** Null on a cancellation, which suggests no dates. */
    startDate: string | null;
    endDate: string | null;
    note: string | null;
    proposedBy: string | null;
    outcome: 'PENDING' | 'ACCEPTED' | 'DECLINED';
  } | null;
  /** Who oversees this leave, by id and name. Null when that falls to HR. */
  manager: { id: string; name: string } | null;
}

export interface TeamLeaveRequest {
  id: string;
  employee: Person;
  kind: LeaveKind;
  label: string;
  reason: string;
  durationDays: number;
  durationType: 'FULL_DAY' | 'HALF_DAY';
  halfDayPeriod: 'FIRST_HALF' | 'SECOND_HALF' | null;
  /** Where the days are expected to come from if approved. */
  chargedLeaveTypeName: string;
  policyVerdict: 'IN_POLICY' | 'OUT_OF_POLICY' | 'NOT_ASSESSED';
  teamName: string | null;
  startDate: string;
  endDate: string;
  /**
   * True when what needs deciding is a cancellation, not the leave itself.
   *
   * One queue holds both, because the employee is waiting either way -- their days stay
   * spent until the cancellation is answered. The row has to know which it is, since
   * approving means opposite things: granting the leave, or undoing it.
   */
  isCancellation: boolean;
  /** Why they want it cancelled, when they said. */
  cancellationReason: string | null;
}

export interface Paystub {
  id: string;
  payDate: string;
  periodStart: string;
  periodEnd: string;
  grossPay: number;
  netPay: number;
}

export interface PayrollLine {
  label: string;
  amount: number;
}

export interface PayCycle {
  periodStart: string;
  periodEnd: string;
  earnings: PayrollLine[];
  deductions: PayrollLine[];
  grossEarnings: number;
  netPay: number;
}

export interface PayrollRun {
  id: string;
  employee: Person;
  periodStart: string;
  periodEnd: string;
  baseSalary: number;
  overtime: number;
  deductions: number;
  netPay: number;
  status: PayrollStatus;
}

export interface CalendarEvent {
  id: string;
  /** Row id in the table the entry came from. Only meaningful when `editable`. */
  sourceId: string;
  title: string;
  /** First day. Named `date` because the grid keys cells by it. */
  date: string;
  endDate: string;
  kind: CalendarEventKind;
  /** Already formatted for display, e.g. "10:00 am". Absent for an all-day entry. */
  startTime?: string;
  endTime?: string;
  location?: string;
  visibility?: string;
  description?: string;
  /** Chip fill, decided by the server so a new leave type needs no client change. */
  color: string;
  /**
   * Whose entry it is, for the two kinds that belong to somebody: leave and anniversaries.
   * Null for holidays and company events, which belong to the organisation.
   *
   * Carried so a panel can show a face beside a name without a second request. The month
   * grid ignores it -- a cell has room for a chip and nothing else.
   */
  person: Person | null;
  /** True only for company events; everything else is managed where it lives. */
  editable: boolean;
}

export interface UpcomingEvent {
  id: string;
  title: string;
  date: string;
  description: string;
}

export interface Announcement {
  id: string;
  subject: string;
  summary: string;
  body: string;
  category: string;
  audience: string;
  /** Release time, or null while it is still a draft. */
  publishedAt: string | null;
  status: 'live' | 'scheduled' | 'draft' | 'archived';
  /** First day it is about, or null for "the day it is released". */
  effectiveFrom: string | null;
  /** Last day it is about, or null for a single day. */
  effectiveUntil: string | null;
  /**
   * Upcoming, current or past, as the server decided it -- never worked out here, so the
   * dashboard and the list cannot disagree. Null for an undated draft.
   */
  lifecycle: Lifecycle | null;
}

/** Where something dated sits relative to today, lower-cased from the API's value. */
export type Lifecycle = 'upcoming' | 'current' | 'past';

export interface DirectoryEmployee extends Person {
  role: string;
  department: string;
  employeeId: string;
  active: boolean;
}

export interface LeaveSummaryEntry {
  label: string;
  remaining: number;
  total: number;
  used: number;
}

export interface EmployeeLeaveCase {
  employee: DirectoryEmployee;
  request: {
    startDate: string;
    endDate: string;
    durationDays: number;
    reason: string;
  };
  approver: Person & { status: 'waiting' | 'approved' | 'rejected' };
  summary: LeaveSummaryEntry[];
}

export interface TeamMetrics {
  headCount: number;
  presentToday: number;
  pendingLeaves: number;
}

export interface PayrollMetrics {
  nextPayDate: string;
  totalMonthlyPayroll: number;
  headCount: number;
}
