/**
 * Persisted enumerations, defined as const objects rather than TypeScript `enum`s.
 *
 * A string `enum` is nominal, so `Role.ADMIN` would not be assignable to the `'ADMIN'`
 * literal published in `@repo/types`. The const-object form keeps the runtime values
 * usable as decorator arguments while staying structurally compatible with the wire
 * contract, which is what lets `role-permissions.ts` assert the two never drift apart.
 *
 * Only *stable application states* live here. Anything HR or an administrator can add,
 * rename, or retire -- leave types, departments, designations, holidays, attendance
 * thresholds -- is a table, so that changing it never requires a migration.
 */

export const Role = {
  ADMIN: 'ADMIN',
  HR: 'HR',
  EMPLOYEE: 'EMPLOYEE',
} as const;

export type Role = (typeof Role)[keyof typeof Role];

export const ROLE_VALUES = Object.values(Role);

/**
 * `PENDING` is the state a Google signup lands in: the person exists and has proved their
 * address, but nobody has decided whether they work here. It is deliberately part of the
 * same field as `SUSPENDED` rather than a separate flag, because all three answer one
 * question -- may this account be used -- and splitting them would let a row be pending and
 * suspended at once.
 */
export const UserStatus = {
  PENDING: 'PENDING',
  ACTIVE: 'ACTIVE',
  SUSPENDED: 'SUSPENDED',
} as const;

export type UserStatus = (typeof UserStatus)[keyof typeof UserStatus];

export const USER_STATUS_VALUES = Object.values(UserStatus);

/**
 * How a day's attendance is classified, decided once from the *first* clock-in and
 * frozen against the policy version in force on that date.
 *
 * Deliberately distinct from presence: presence answers "is this person clocked in right
 * now" and is derived from an open session, never stored.
 */
export const AttendanceStatus = {
  ON_TIME: 'ON_TIME',
  BUFFER: 'BUFFER',
  LATE: 'LATE',
  ABSENT: 'ABSENT',
  ON_LEAVE: 'ON_LEAVE',
  HOLIDAY: 'HOLIDAY',
} as const;

export type AttendanceStatus = (typeof AttendanceStatus)[keyof typeof AttendanceStatus];

export const ATTENDANCE_STATUS_VALUES = Object.values(AttendanceStatus);

/** Where a clock-in or clock-out came from, so corrections are distinguishable. */
export const AttendanceSource = {
  WEB: 'WEB',
  ADMIN: 'ADMIN',
  SYSTEM: 'SYSTEM',
} as const;

export type AttendanceSource = (typeof AttendanceSource)[keyof typeof AttendanceSource];

export const ATTENDANCE_SOURCE_VALUES = Object.values(AttendanceSource);

export const LeaveRequestStatus = {
  DRAFT: 'DRAFT',
  PENDING: 'PENDING',
  APPROVED: 'APPROVED',
  REJECTED: 'REJECTED',
  CANCELLED: 'CANCELLED',
} as const;

export type LeaveRequestStatus = (typeof LeaveRequestStatus)[keyof typeof LeaveRequestStatus];

export const LEAVE_REQUEST_STATUS_VALUES = Object.values(LeaveRequestStatus);

/**
 * Flags how quickly a request needs attention. Both values follow the same approval
 * path; urgency only affects how the request is surfaced to HR.
 */
export const LeaveUrgency = {
  REGULAR: 'REGULAR',
  EMERGENCY: 'EMERGENCY',
} as const;

export type LeaveUrgency = (typeof LeaveUrgency)[keyof typeof LeaveUrgency];

export const LEAVE_URGENCY_VALUES = Object.values(LeaveUrgency);

/**
 * How a leave type reaches a decision.
 *
 * A stable application state rather than a table, because each value changes what the code
 * does: `ALWAYS` skips the queue, `BY_NOTICE` measures the request against the type's own
 * bands, and `NEVER` is the original behaviour of sending everything to a manager. The bands
 * themselves *are* configuration and live in a column HR can edit.
 */
export const LeaveAutoApproval = {
  ALWAYS: 'ALWAYS',
  BY_NOTICE: 'BY_NOTICE',
  NEVER: 'NEVER',
} as const;

export type LeaveAutoApproval = (typeof LeaveAutoApproval)[keyof typeof LeaveAutoApproval];

export const LEAVE_AUTO_APPROVAL_VALUES = Object.values(LeaveAutoApproval);

/** Where a request stood against its type's notice policy when it was filed. */
export const LeavePolicyVerdict = {
  IN_POLICY: 'IN_POLICY',
  OUT_OF_POLICY: 'OUT_OF_POLICY',
  NOT_ASSESSED: 'NOT_ASSESSED',
} as const;

export type LeavePolicyVerdict = (typeof LeavePolicyVerdict)[keyof typeof LeavePolicyVerdict];

export const LEAVE_POLICY_VERDICT_VALUES = Object.values(LeavePolicyVerdict);

/**
 * A whole working day, or half of one.
 *
 * Stored as checked text rather than a PostgreSQL enum, like the team invite status, so a
 * later value is a constraint change rather than an `ALTER TYPE`.
 */
export const LeaveDurationType = {
  FULL_DAY: 'FULL_DAY',
  HALF_DAY: 'HALF_DAY',
} as const;

export type LeaveDurationType = (typeof LeaveDurationType)[keyof typeof LeaveDurationType];

export const LEAVE_DURATION_TYPE_VALUES = Object.values(LeaveDurationType);

/** Which half of the working day a half-day leave covers. */
export const HalfDayPeriod = {
  FIRST_HALF: 'FIRST_HALF',
  SECOND_HALF: 'SECOND_HALF',
} as const;

export type HalfDayPeriod = (typeof HalfDayPeriod)[keyof typeof HalfDayPeriod];

export const HALF_DAY_PERIOD_VALUES = Object.values(HalfDayPeriod);

/** What a manager asked for on approved leave: other dates, or none at all. */
export const LeaveProposalKind = {
  CHANGE: 'CHANGE',
  CANCEL: 'CANCEL',
} as const;

export type LeaveProposalKind = (typeof LeaveProposalKind)[keyof typeof LeaveProposalKind];

/**
 * Ledger entry kinds. A balance is the sum of its transactions, which is what makes an
 * incorrect balance traceable to the operation that caused it.
 *
 * `RESERVED` is written when a request is submitted and reversed when it is approved
 * (becoming `USED`), rejected, or cancelled.
 */
export const LeaveTransactionType = {
  ALLOCATION: 'ALLOCATION',
  ADJUSTMENT: 'ADJUSTMENT',
  RESERVED: 'RESERVED',
  USED: 'USED',
  REVERSAL: 'REVERSAL',
} as const;

export type LeaveTransactionType = (typeof LeaveTransactionType)[keyof typeof LeaveTransactionType];

export const LEAVE_TRANSACTION_TYPE_VALUES = Object.values(LeaveTransactionType);

/**
 * How a fractional entitlement becomes a number of days.
 *
 * 240 working days over a 14-day cycle is 17.14, and what an organisation does with the
 * remainder is a policy decision rather than an arithmetic one -- so it is stored and chosen
 * rather than decided quietly in a service. FLOOR never grants a day that was not earned,
 * which is why it is the default; the others exist because a company may prefer to round in
 * the employee's favour, and that is not this system's call to make.
 */
export const LeaveRoundingPolicy = {
  /** 17.14 becomes 17. Never grants an unearned day. */
  FLOOR: 'FLOOR',
  /** 17.14 becomes 18. */
  CEIL: 'CEIL',
  /** 17.14 becomes 17; 17.6 becomes 18. */
  NEAREST: 'NEAREST',
  /** 17.14 becomes 17.0; 17.4 becomes 17.5. Half-day granularity. */
  HALF_DAY: 'HALF_DAY',
} as const;

export type LeaveRoundingPolicy = (typeof LeaveRoundingPolicy)[keyof typeof LeaveRoundingPolicy];

export const LEAVE_ROUNDING_POLICY_VALUES = Object.values(LeaveRoundingPolicy);

/** Why a calendar day inside a leave range was not counted against the balance. */
export const NonWorkingReason = {
  WEEKEND: 'WEEKEND',
  HOLIDAY: 'HOLIDAY',
} as const;

export type NonWorkingReason = (typeof NonWorkingReason)[keyof typeof NonWorkingReason];

export const NON_WORKING_REASON_VALUES = Object.values(NonWorkingReason);

/**
 * Who a company event or an announcement is addressed to.
 *
 * Deliberately an enum plus a nullable `department_id` rather than an absent department
 * meaning "everyone": a row that targets one department and a row that targets the whole
 * organisation are different intents, and inferring the difference from a null would make
 * an accidentally-cleared department silently broadcast to all staff.
 */
export const AudienceScope = {
  ALL: 'ALL',
  DEPARTMENT: 'DEPARTMENT',
} as const;

export type AudienceScope = (typeof AudienceScope)[keyof typeof AudienceScope];

export const AUDIENCE_SCOPE_VALUES = Object.values(AudienceScope);

/**
 * Announcement categories, from the "Category" select in the broadcast dialog.
 *
 * These are an enum rather than a table because they change the way a message is
 * presented -- an urgent notice is styled and ordered differently -- so adding one is a
 * front-end change anyway, not something HR can do unaided.
 */
export const AnnouncementCategory = {
  GENERAL: 'GENERAL',
  POLICY: 'POLICY',
  EVENT: 'EVENT',
  URGENT: 'URGENT',
} as const;

export type AnnouncementCategory = (typeof AnnouncementCategory)[keyof typeof AnnouncementCategory];

export const ANNOUNCEMENT_CATEGORY_VALUES = Object.values(AnnouncementCategory);

/**
 * Which part of the application a notification belongs to.
 *
 * Drives both the sidebar counts and the bell's filter, so one column serves both and
 * they cannot disagree about how many unread items a section has.
 */
export const NotificationCategory = {
  LEAVE: 'LEAVE',
  ANNOUNCEMENT: 'ANNOUNCEMENT',
  CALENDAR: 'CALENDAR',
  ATTENDANCE: 'ATTENDANCE',
  WORKFORCE: 'WORKFORCE',
} as const;

export type NotificationCategory = (typeof NotificationCategory)[keyof typeof NotificationCategory];

export const NOTIFICATION_CATEGORY_VALUES = Object.values(NotificationCategory);

/**
 * The specific thing that happened.
 *
 * Kept separate from the category because the category is what a screen groups by, while
 * the type is what decides the wording and the icon. Stored rather than derived so an
 * old notification keeps reading the way it did when it was written.
 */
export const NotificationType = {
  LEAVE_REQUESTED: 'LEAVE_REQUESTED',
  LEAVE_APPROVED: 'LEAVE_APPROVED',
  LEAVE_REJECTED: 'LEAVE_REJECTED',
  LEAVE_CANCELLED: 'LEAVE_CANCELLED',
  ANNOUNCEMENT_PUBLISHED: 'ANNOUNCEMENT_PUBLISHED',
  ANNOUNCEMENT_SCHEDULED: 'ANNOUNCEMENT_SCHEDULED',
  EVENT_CREATED: 'EVENT_CREATED',
  EVENT_CANCELLED: 'EVENT_CANCELLED',
  HOLIDAY_DECLARED: 'HOLIDAY_DECLARED',
  CLOCKED_IN: 'CLOCKED_IN',
  CLOCKED_OUT: 'CLOCKED_OUT',
  ARRIVED_LATE: 'ARRIVED_LATE',
  EMPLOYEE_JOINED: 'EMPLOYEE_JOINED',
  /** Somebody signed up with Google and is waiting on a decision. Managers only. */
  SIGNUP_REQUESTED: 'SIGNUP_REQUESTED',
} as const;

export type NotificationType = (typeof NotificationType)[keyof typeof NotificationType];

export const NOTIFICATION_TYPE_VALUES = Object.values(NotificationType);

/**
 * What a Telegram connect token is for.
 *
 * Stored on the token rather than inferred from the chat it is redeemed in, because the two
 * carry different authority: an employee's token connects their own notifications, and a
 * group token points the whole organisation's clock-in feed at a chat. Inferring would mean
 * any employee's personal link, pasted into a group, could rebind that feed.
 */
export const TelegramLinkPurpose = {
  /** One employee connecting their own chat. */
  EMPLOYEE: 'EMPLOYEE',
  /** An administrator binding the group that clock-ins are posted to. */
  GROUP: 'GROUP',
  /**
   * An administrator binding the group the daily leave summary is posted to.
   *
   * Its own purpose rather than a flag on `GROUP`, because the two feeds must not be
   * pointed at the same chat by accident: a token minted for one is refused by the other,
   * and the chat already bound to one is refused for the other.
   */
  LEAVE_GROUP: 'LEAVE_GROUP',
  /**
   * An administrator binding the group announcements, company events and work anniversaries
   * are posted to. A third feed rather than a reuse of either of the others, for the same
   * reason those two are apart: news posted into a room of arrivals is news nobody reads.
   */
  ANNOUNCEMENT_GROUP: 'ANNOUNCEMENT_GROUP',
  /**
   * An administrator binding the team group every employee is invited into.
   *
   * Not a feed -- nothing is posted there -- so unlike the three above it may share a chat
   * with any of them. It still has its own purpose, because binding it is a decision about
   * who the bot lets into a chat, and a token minted for a feed must not make it.
   */
  TEAM_GROUP: 'TEAM_GROUP',
} as const;

export type TelegramLinkPurpose = (typeof TelegramLinkPurpose)[keyof typeof TelegramLinkPurpose];

export const TELEGRAM_LINK_PURPOSE_VALUES = Object.values(TelegramLinkPurpose);

/**
 * Which of the day's four reminders a delivery was.
 *
 * Stored on the delivery row, and the reason it is an enum rather than free text is that the
 * three of them together with the employee and the date are the uniqueness key that stops a
 * reminder being sent twice -- after a restart, after a retry, after a minute the scheduler
 * ran late and caught up on.
 */
export const ReminderKind = {
  /** The shift is starting: clock in. */
  SHIFT_START: 'SHIFT_START',
  /** The grace has passed and there is still no clock-in. */
  MISSING_CLOCK_IN: 'MISSING_CLOCK_IN',
  /** The shift is over: clock out. */
  SHIFT_END: 'SHIFT_END',
  /** The shift ended a while ago and the session is still open. */
  MISSING_CLOCK_OUT: 'MISSING_CLOCK_OUT',
} as const;

export type ReminderKind = (typeof ReminderKind)[keyof typeof ReminderKind];

export const REMINDER_KIND_VALUES = Object.values(ReminderKind);

/**
 * Which monthly score an administrator's adjustment corrects. The criteria each allows are
 * defined once, in `SCORE_CRITERIA` in `@repo/types`, and checked by the table's constraint.
 */
export const ScoreType = {
  ATTENDANCE: 'ATTENDANCE',
  LEAVE: 'LEAVE',
} as const;

export type ScoreType = (typeof ScoreType)[keyof typeof ScoreType];

export const SCORE_TYPE_VALUES = Object.values(ScoreType);

/**
 * Where one invite into the team group stands.
 *
 * - `SENT`: a personal join link is live and waiting to be tapped.
 * - `JOINED`: the person is in the group -- through this link, or found there already.
 * - `EXPIRED`: the link ran out unused.
 * - `REVOKED`: withdrawn -- replaced by a newer link, or its person disconnected or left.
 * - `LEFT`: they were in the group and are not any more.
 *
 * Stored as checked text rather than a PostgreSQL enum, so a state added later is a
 * constraint change instead of an `ALTER TYPE` that cannot run inside a transaction.
 */
export const TeamInviteStatus = {
  SENT: 'SENT',
  JOINED: 'JOINED',
  EXPIRED: 'EXPIRED',
  REVOKED: 'REVOKED',
  LEFT: 'LEFT',
} as const;

export type TeamInviteStatus = (typeof TeamInviteStatus)[keyof typeof TeamInviteStatus];

export const TEAM_INVITE_STATUS_VALUES = Object.values(TeamInviteStatus);
