/**
 * HRMS domain contracts shared between the API and clients.
 *
 * Type-only by design: runtime values such as the entity enums stay inside the API and are
 * checked against these declarations at compile time. The permission catalogue in
 * `permissions.ts` is the one shared value, for the reason given there.
 *
 * Day counts cross the wire as `number` and dates as ISO strings. Anything the server can
 * compute -- remaining balance, worked seconds, head count -- is computed there, so two
 * clients can never disagree about it.
 */

import type { PersonSummary } from './auth';

export interface NamedOption {
  id: string;
  name: string;
  isActive: boolean;
}

/**
 * A kind of employment: full-time, probation, intern, and whatever else exists.
 *
 * The three flags are the whole behaviour, and a client reads them rather than the name --
 * a form asks for a duration because `requiresDuration` says so, not because the type is
 * called "Probation".
 */
export interface EmployeeType extends NamedOption {
  description: string | null;
  /** Whether this kind of employment earns annual leave at all. */
  annualLeaveEligible: boolean;
  /** Whether annual leave starts only once the employment period has finished. */
  eligibleAfterPeriod: boolean;
  /** Whether a duration in months has to be given when somebody is put on this type. */
  requiresDuration: boolean;
  displayOrder: number;
}

export interface LeaveType extends NamedOption {
  code: string;
  description: string | null;
  isPaid: boolean;
  defaultDays: number;
  /**
   * The allocation for an employee still serving a qualifying period, when it differs.
   *
   * Sick leave is the case it exists for: three days on probation or an internship, the full
   * allowance once confirmed. Null -- every other type -- means the type makes no distinction
   * and `defaultDays` applies to everybody.
   *
   * Who counts as still qualifying is not decided by name: it is whoever their employee type
   * restricts to a subset of the leave types, which is the same rule that leaves a
   * probationer with sick leave alone.
   */
  probationDefaultDays: number | null;
  requiresAttachment: boolean;
  /** Hex colour for progress bars and calendar chips. */
  color: string;
  displayOrder: number;
  /**
   * Office working days that must pass before one day of this type is earned.
   *
   * `null` -- the default, and what every existing type has -- means the type is granted
   * flat: everybody receives `defaultDays` for the whole leave year however long they have
   * worked here. A number turns the type into an earned one: nobody starts with anything,
   * and the system credits one day for every this-many office working days that elapse.
   * `defaultDays` is then unused and reads 0.
   *
   * Held per leave type rather than as one organisation-wide setting so that "Annual Leave
   * accrues, Sick Leave does not" needs no code, and so nothing has to test a leave type's
   * `code` to decide how it behaves.
   */
  accrualWorkingDays: number | null;
  /**
   * How a request of this type is measured against the notice policy.
   *
   * The name is historical: nothing approves itself any more, and every request of every type
   * waits for HR. What the value still decides is the verdict HR is shown and the score reads.
   * `ALWAYS` is in policy however short the notice -- sick leave. `NEVER` is not assessed at
   * all. `BY_NOTICE` measures the request against {@link policyTiers}: outside them it is a
   * late request and costs the employee ten points on their leave score.
   */
  autoApproval: LeaveAutoApproval;
  /**
   * The most full-day-equivalent days of this type one employee may request in a calendar
   * month, or null for no monthly cap. Casual leave is 2. Pending requests count against it,
   * and a request that would exceed it is refused rather than sent to HR.
   */
  monthlyLimitDays: number | null;
  /**
   * Where this type sits in the order half days are paid from, or null when it neither
   * allows half-day requests nor pays for them. Casual leave is 1 and Annual Leave 2: a half
   * day comes out of casual leave while it can, and out of annual leave otherwise.
   */
  halfDayFundingOrder: number | null;
  /**
   * The length bands and the notice each one needs. Only read when `BY_NOTICE`.
   *
   * Casual leave is two bands -- one day at three days' notice, up to three days at ten --
   * and a four-day request falls past both, which is how "no more than three at a time" is
   * expressed without a separate maximum. Annual leave is one band of five days at
   * twenty-one days' notice.
   */
  policyTiers: LeavePolicyTier[];
  /**
   * Whether leave of this type needs the employee's work handing over.
   *
   * False for sick leave, which nobody can prepare for. True everywhere else, which is what
   * puts the manager's handover question on the approved leave.
   */
  requiresHandover: boolean;
}

/** How a leave type is measured against the notice policy. See `LeaveType.autoApproval`. */
export type LeaveAutoApproval = 'ALWAYS' | 'BY_NOTICE' | 'NEVER';

/** A whole working day, or half of one. */
export type LeaveDurationType = 'FULL_DAY' | 'HALF_DAY';

/** Which half of the working day a half-day leave covers. */
export type HalfDayPeriod = 'FIRST_HALF' | 'SECOND_HALF';

/**
 * How much of a request can still be changed, judged in the organisation's timezone.
 *
 * - `OPEN`: the first day has not passed. Everything is still possible.
 * - `IN_PROGRESS`: it started before today and ends today or later. Part of it is history,
 *   so it can no longer be edited or cancelled; a pending one can still be decided.
 * - `HISTORICAL`: the last day has passed. Read-only through every ordinary workflow.
 */
export type LeaveLockState = 'OPEN' | 'IN_PROGRESS' | 'HISTORICAL';

/** A leave type named in a response, without the whole configuration row. */
export interface LeaveTypeRef {
  id: string;
  name: string;
  code: string;
}

/** One length band of a notice policy: leave this long needs this much warning. */
export interface LeavePolicyTier {
  /** The longest request, in working days, this band covers. */
  upToDays: number;
  /** Calendar days between applying and the first day of leave. */
  noticeDays: number;
}

/**
 * Where a request stood against its type's notice policy when it was filed.
 *
 * Frozen at submission rather than recomputed, because it is a statement about what the
 * employee did with the rules that were in force -- editing the policy in March must not
 * retroactively make February's requests late.
 *
 * `NOT_ASSESSED` is a type with no notice rule. It goes to a manager like every request
 * always has, and it is not a departure from anything, so it costs nothing on the score.
 */
export type LeavePolicyVerdict = 'IN_POLICY' | 'OUT_OF_POLICY' | 'NOT_ASSESSED';

export interface Holiday {
  id: string;
  name: string;
  holidayDate: string;
  description: string | null;
  isActive: boolean;
}

export interface OrganizationSettings {
  organizationName: string;
  timezone: string;
  employeeCodePrefix: string;
  leaveYearStartMonth: number;
  currencyCode: string;
}

/**
 * When the shift reminders go out, and whether they go out at all.
 *
 * The shift times themselves are not here: they belong to the attendance policy, which is
 * already the answer to "when does the working day start" for classification and for
 * lateness. Reminders read that same policy per employee per date, so an organisation with
 * two shifts needs nothing extra, and moving a shift moves its reminders with it. What is
 * configurable here is only what the policy has no opinion about -- how long to wait before
 * chasing somebody who has not clocked in or out.
 */
export interface ReminderSettings {
  enabled: boolean;
  /** Minutes after the shift starts before somebody with no clock-in is chased. */
  clockInReminderMinutes: number;
  /** Minutes after the shift ends before a session still open is chased. */
  clockOutReminderMinutes: number;
  /**
   * Whether a Telegram bot is configured at all.
   *
   * Read-only, and it is the difference between "switched off" and "cannot send". The
   * settings screen says so outright, because the switch above reads as working otherwise
   * and the first anybody would learn is that the reminders never arrived.
   */
  telegramConfigured: boolean;
  /**
   * The bot's public @username, when one is configured.
   *
   * The token itself is never published: it is a credential, and a screen only needs to show
   * which bot employees will be talking to.
   */
  telegramBotUsername: string | null;
  /**
   * Whether clocking in and out is announced -- to the group, and to the person.
   *
   * Separate from `enabled` because they are different things to an employee: a reminder
   * tells you something about your own day, an announcement tells the office you arrived.
   */
  clockAlertsEnabled: boolean;
  /**
   * The group the daily leave summary is posted to, or null when it is posted nowhere.
   *
   * A different chat from the clock-in group and never the same one: a summary in a room
   * filling up with arrivals would be missed by the people who needed it, and connecting one
   * chat to both is refused. One bot serves both, so there is no second token to manage.
   */
  telegramLeaveGroupTitle: string | null;
  /**
   * The connected group's name, or null when clock-ins are posted nowhere.
   *
   * The chat id is not published, for the same reason an employee's is not: it is an address
   * messages are delivered to, and no screen needs it.
   */
  telegramGroupTitle: string | null;
  /**
   * The group announcements, company events and work anniversaries are posted to, or null
   * when they are posted nowhere. Named rather than identified, like the other two feeds.
   */
  telegramAnnouncementGroupTitle: string | null;
  /**
   * The team group every employee is invited into, or null when none is set up.
   *
   * Not a feed: nothing is posted there. The bot sends each employee a personal join link
   * and approves the request that comes back, which is why it may share a chat with any of
   * the feeds above.
   */
  telegramTeamGroupTitle: string | null;
  /** The group's welcome for a new joiner as an administrator wrote it; null for the default. */
  teamGroupWelcomeTemplate: string | null;
  /** The new joiner's own welcome note, likewise; null for the default. */
  teamGroupDirectWelcomeTemplate: string | null;
  /**
   * Whether the token in use was saved from these settings, rather than living in the
   * server's environment.
   *
   * What it decides is whether an administrator may remove it. A token in the environment is
   * not theirs to delete from a browser, and a Remove button that silently did nothing would
   * be worse than its absence.
   */
  telegramTokenManaged: boolean;
}

/** A single-use deep link that connects the employee who asked for it to a Telegram chat. */
export interface TelegramConnectLink {
  /** `https://t.me/<bot>?start=<token>`. Opening it in Telegram does the rest. */
  url: string;
  expiresAt: string;
}

/**
 * Whether the signed-in person's Telegram is connected yet.
 *
 * Deliberately tiny, because it is polled. After the connect link is opened, the browser has
 * no way of knowing whether the person pressed Start -- that happens inside Telegram, and
 * Telegram tells the bot rather than the page. So the page asks, every couple of seconds,
 * until the answer changes. Keeping the response to two fields is what makes asking that
 * often cost nothing, and is why this is not `/auth/me`, which loads relations and resolves
 * a shift policy to answer the same question.
 */
export interface TelegramLinkStatus {
  linked: boolean;
  /** The connected account's @username, when Telegram exposes one. */
  username: string | null;
}

/**
 * A single-use link that binds a Telegram group as the one clock-ins are posted to.
 *
 * Two ways to use it, because there are two situations. The URL uses Telegram's
 * `?startgroup=` parameter, which adds the bot to a chosen group and delivers the command
 * there -- joining and identifying the group in one step. A bot already in the group is not
 * re-added by that flow, so the command is given as text to paste into the group instead.
 */
export interface TelegramGroupLink {
  url: string;
  /** `/start <token>`, for a bot that is already a member. */
  command: string;
  expiresAt: string;
}

/** One named slot in the working day: a name and the time it runs. */
export interface PolicyBreak {
  id: string;
  name: string;
  startTime: string;
  endTime: string;
}

/** A slot being created or replaced, before the server has given it an id. */
export type PolicyBreakInput = Omit<PolicyBreak, 'id'>;

/**
 * One version of the attendance rules: a working day, with the date it starts.
 *
 * Split from {@link AttendancePolicy} so a scheduled change can be described in the same
 * shape as the rules in force without nesting one inside the other for ever.
 */
export interface AttendancePolicyRules {
  id: string;
  name: string;
  workStartTime: string;
  workEndTime: string;
  onTimeUntil: string;
  bufferUntil: string;
  /**
   * ISO weekdays that are *working* days, 1 = Monday through 7 = Sunday.
   *
   * The weekend is the complement of this rather than a field of its own, so the two can
   * never disagree: a Friday-Saturday weekend is `[7, 1, 2, 3, 4]`.
   */
  workingDays: number[];
  /** Breakfast, lunch, and any others HR has defined, in start-time order. */
  breaks: PolicyBreak[];
  effectiveFrom: string;
  version: number;
}

/**
 * The rules in force **today**, plus whatever change is queued behind them.
 *
 * Both, because either alone misleads. The newest version is normally a date that has not
 * arrived yet -- a change is saved to start on a chosen day -- so presenting it as the
 * current rules made this the one screen that disagreed with the policy lateness and shift
 * reminders actually read. Presenting only what is in force would instead make a change
 * somebody saved this morning look as though it had not saved.
 */
export interface AttendancePolicy extends AttendancePolicyRules {
  /** Saved, but starting on a later date. Null when today's rules are the latest. */
  scheduled: AttendancePolicyRules | null;
}

/** How a day was classified. `PRESENT` is the roll-up the tables display. */
export type AttendanceStatus = 'ON_TIME' | 'BUFFER' | 'LATE' | 'ABSENT' | 'ON_LEAVE' | 'HOLIDAY';

/** Whether someone is working right now. Derived from an open session, never stored. */
export type PresenceState = 'CLOCKED_IN' | 'CLOCKED_OUT' | 'ON_LEAVE' | 'NOT_STARTED';

export interface AttendanceSessionSummary {
  id: string;
  startedAt: string;
  endedAt: string | null;
  /** True when the system closed a session left open past its business date. */
  autoClosed: boolean;
}

export interface AttendanceDay {
  id: string;
  attendanceDate: string;
  firstClockInAt: string | null;
  lastClockOutAt: string | null;
  attendanceStatus: AttendanceStatus | null;
  totalWorkSeconds: number;
  requiresReview: boolean;
  note: string | null;
  /**
   * Why this day counts as an unauthorised absence, or null when it does not.
   *
   * A working day with nothing recorded and no leave request over it is one on its own: the
   * person was expected, asked for nothing, and did not come. A day covered by a request that
   * is still waiting, or was refused, is not -- the refusal is the leave score's business, not
   * this one's -- unless the employee's manager looked at it and marked it. This carries which.
   */
  unauthorizedAbsence: UnauthorizedAbsence | null;
}

export interface UnauthorizedAbsence {
  /** `NO_REQUEST`: absent with no leave asked for. `MANAGER`: the manager marked it. */
  source: 'NO_REQUEST' | 'MANAGER';
  /** Who marked it, for a manager's mark. Null when the day counted on its own. */
  markedBy: PersonSummary | null;
  note: string | null;
}

/** The dashboard's "Today's Status" card. */
export interface TodayAttendance {
  date: string;
  presence: PresenceState;
  attendanceStatus: AttendanceStatus | null;
  firstClockInAt: string | null;
  lastClockOutAt: string | null;
  /** Includes time elapsed in an open session at the moment of the request. */
  workedSeconds: number;
  /**
   * Minutes past the moment lateness begins, when `attendanceStatus` is `LATE`.
   *
   * Measured from the policy's "Late after" and not its "Last arrival", exactly as
   * {@link LateArrival.minutesLate} is: the same clock-in must not read as one figure on
   * your own card and another on HR's. Null on any day that is not late, and on a record
   * too old to carry the policy version it was judged against.
   */
  minutesLate: number | null;
  shiftStartTime: string | null;
  sessions: AttendanceSessionSummary[];
}

/** One row of the Workforce Status panel. */
export interface WorkforceMemberStatus {
  employee: PersonSummary;
  presence: PresenceState;
  firstClockInAt: string | null;
  /** Name of the leave type when `presence` is `ON_LEAVE`. */
  leaveTypeName: string | null;
}

export interface WorkforceStatus {
  presentCount: number;
  onLeaveCount: number;
  totalCount: number;
  members: WorkforceMemberStatus[];
}

/**
 * Somebody who arrived late today, and how often they have this month.
 *
 * Both figures are counted from `attendance_records` at request time rather than stored.
 * That is what makes the monthly tally reset on the first of the month without anything
 * having to run: the query simply asks about a different month. It also means an HR
 * correction to a past day changes the count immediately, where a stored counter would keep
 * the old number until somebody noticed.
 */
export interface LateArrival {
  employee: PersonSummary;
  /** When they clocked in today. */
  clockInAt: string;
  /**
   * Minutes past the moment lateness begins -- the policy's "Late after", not its
   * "Last arrival". The grace period between the two is not counted against them.
   */
  minutesLate: number | null;
  /** Days late so far this calendar month, today included. */
  lateDaysThisMonth: number;
}

/** One employee's lateness across a chosen month. */
export interface LateReportRow {
  employee: PersonSummary;
  /** Days classified LATE in the month. */
  lateDays: number;
  /** Those dates, so a reader can see the pattern rather than only the total. */
  dates: string[];
  /** Total minutes past their own on-time threshold across those days. */
  totalMinutesLate: number;
}

/**
 * One employee's punctuality over a month, as the external report states it.
 *
 * Counts only, and only these. The report is read by another system that grades people on
 * turning up on time, so it carries the four numbers that judgement rests on and nothing
 * else -- no identifiers, no department, no dates. Anything more would be this company's
 * business travelling further than the question asked.
 */
export interface PunctualityRow {
  fullName: string;
  /**
   * Days the office was open for this person in the month so far.
   *
   * The month to date, not the whole month: on the third of the month nobody has worked
   * twenty days, and a denominator that pretends otherwise makes every employee look absent.
   * Counted from their joining date where they joined mid-month, past holidays and past
   * whatever the attendance policy calls the weekend.
   */
  workingDays: number;
  /** Days they first clocked in after the policy's cut-off. */
  lateDays: number;
  /** Days they first clocked in on or before it. */
  onTimeDays: number;
  /** Days present as a percentage of working days, to one decimal place. */
  attendanceRate: number;
}

/**
 * Everybody's punctuality for a month, in four bands.
 *
 * The bands are by late days alone -- none, one, two, more -- because that is the question
 * being asked. Absence shows in `attendanceRate` rather than moving somebody between bands:
 * somebody who was away for a fortnight and on time whenever they came in has not been late.
 */
export interface PunctualityReport {
  /** The month reported, as `YYYY-MM`. */
  month: string;
  /** Never late. */
  A: PunctualityRow[];
  /** Late exactly once. */
  B: PunctualityRow[];
  /** Late exactly twice. */
  C: PunctualityRow[];
  /** Late more than twice. */
  D: PunctualityRow[];
}

/**
 * A month's late-arrival report.
 *
 * Reads history rather than any running total, so a month can be asked about years later and
 * answers the same. Attendance records are never deleted, which is what makes that true.
 */
export interface LateReport {
  /** The month asked for, as `YYYY-MM`. */
  month: string;
  monthLabel: string;
  /** Employees with at least one late day, worst first. */
  items: LateReportRow[];
  /** Late days across everybody, for the header figure. */
  totalLateDays: number;
}

/** Today's late arrivals, with the month they belong to so a client can label the total. */
export interface LateArrivalsToday {
  /** `YYYY-MM-DD` in the organisation's timezone, so "today" is unambiguous. */
  date: string;
  /** The month the tallies cover, e.g. "August 2026". */
  monthLabel: string;
  items: LateArrival[];
}

/**
 * What became of a request.
 *
 * `CANCELLATION_REQUESTED` is derived rather than stored: the row is still `APPROVED`,
 * because that is what the leave still is until somebody rules on the cancellation -- its
 * days are still spent and the person is still away. Deriving it is what keeps every reader
 * of "is this leave approved" correct without knowing cancellations exist.
 */
export type LeaveRequestStatus =
  'DRAFT' | 'PENDING' | 'APPROVED' | 'CANCELLATION_REQUESTED' | 'REJECTED' | 'CANCELLED';

export type LeaveUrgency = 'REGULAR' | 'EMERGENCY';

/**
 * What became of a request, as somebody reading a history asks about it.
 *
 * Finer than the status, and deliberately so: the status says a request is `APPROVED`, but
 * "the policy let it through on the spot" and "a person in HR agreed to it" are different
 * facts about the organisation, and the same is true of a request withdrawn while it waited
 * against leave that had been granted and was then called off. Both distinctions are already
 * in the row -- `autoApproved`, and whether anybody had reviewed it before it was cancelled
 * -- and this is the name for the combination so that every reader uses the same one.
 *
 * `DRAFT` and `CANCELLATION_REQUESTED` have no outcome of their own: a draft was never asked
 * for, and leave with a cancellation outstanding is still approved until somebody rules on it.
 */
export type LeaveOutcome =
  'PENDING' | 'AUTO_APPROVED' | 'APPROVED' | 'REJECTED' | 'CANCELLED' | 'WITHDRAWN';

/** Every outcome, in the order a request travels through them. */
export const LEAVE_OUTCOME_VALUES = [
  'PENDING',
  'AUTO_APPROVED',
  'APPROVED',
  'REJECTED',
  'CANCELLED',
  'WITHDRAWN',
] as const satisfies readonly LeaveOutcome[];

/**
 * How a filtered history breaks down, for the cards above it.
 *
 * Counted by the server across the whole result rather than by the client across the page it
 * happens to be showing: a card reading "3 pending" beside a list paged twenty at a time has
 * to mean three in total, or it is worse than no number.
 */
export interface LeaveRequestSummary {
  /** Every request the filters match, whatever became of it. */
  total: number;
  byOutcome: Record<LeaveOutcome, number>;
}

/**
 * One leave type's position for a user in a leave year.
 *
 * `remaining` is the number the interface shows large and `allocated` is the
 * denominator. Only approved leave reduces `remaining`: days awaiting a decision are
 * reported separately in `reserved`, because a request that may still be refused has not
 * been taken. Submitting is nevertheless refused when it would exceed
 * `remaining - reserved`, so the two cannot drift apart in practice.
 */
export interface LeaveBalance {
  leaveTypeId: string;
  leaveTypeName: string;
  leaveTypeCode: string;
  color: string;
  leaveYear: number;
  allocated: number;
  /**
   * Non-null when `allocated` was set by an administrator rather than derived.
   *
   * Published so a screen can say which figure it is showing: a granted type's allowance
   * normally follows the leave type and an earned type's follows the accrual, and an
   * allowance that silently stopped doing either would be impossible to explain. Zero is a
   * real value here -- an allowance of no days -- which is why the field is nullable rather
   * than defaulting to zero.
   */
  manualAllocated: number | null;
  carriedForward: number;
  /** Days consumed by approved leave. This is what reduces `remaining`. */
  used: number;
  /**
   * How much of `used` was taken before this system existed.
   *
   * Part of the used figure rather than beside it -- those days were taken -- and published
   * separately so that an administrator correcting the number can see what is already
   * recorded, and so a screen can explain a figure no leave request accounts for.
   */
  openingUsed: number;
  /** Days in submitted requests awaiting a decision. Does not reduce `remaining`. */
  reserved: number;
  adjustments: number;
  remaining: number;
  /**
   * How this year's entitlement was arrived at, or `null` for a leave type granted flat.
   *
   * Non-null tells a screen that `allocated` was computed from the employee's eligible
   * working days rather than handed out, which is what lets it explain a prorated figure
   * instead of presenting it as an arbitrary one.
   */
  entitlement: LeaveEntitlementBreakdown | null;
}

/**
 * What a recalculation pass changed.
 *
 * Returned by the recalculate endpoint so the caller can say what happened rather than
 * claiming success and leaving the reader to go and look.
 */
export interface EntitlementRunSummary {
  /** Employee leave-years whose entitlement moved. */
  changed: number;
  /** Employees entitled to nothing: no joining date, or a period that has not finished. */
  unresolved: number;
  /** Employees whose entitlement could not be computed; the next run retries them. */
  failed: number;
}

/**
 * How a year's entitlement was arrived at, for a leave type that is earned.
 *
 * Present so a prorated figure can be explained to the person holding it. "9 days" invites
 * the question of why it is not the full year, and the eligible range and the cycle are the
 * answer.
 */
export interface LeaveEntitlementBreakdown {
  /** The first day the employee could earn against, or null if they were never eligible. */
  eligibilityStartDate: string | null;
  /** Office working days between that date and the end of the leave year. */
  eligibleWorkingDays: number;
  /** Working days that earn one day of leave. */
  cycleWorkingDays: number;
  /** The rounding applied to the division. */
  roundingPolicy: 'FLOOR' | 'CEIL' | 'NEAREST' | 'HALF_DAY';
  /** Whether this is a part year: eligibility began after the leave year did. */
  prorated: boolean;
}

export interface LeaveRequestDay {
  leaveDate: string;
  dayFraction: number;
  nonWorkingReason: 'WEEKEND' | 'HOLIDAY' | null;
}

export interface LeaveRequest {
  id: string;
  employee: PersonSummary;
  leaveTypeId: string;
  leaveTypeName: string;
  color: string;
  leaveYear: number;
  startDate: string;
  endDate: string;
  /** Working days charged, which is less than the span when it covers a weekend. */
  requestedDays: number;
  /** A half day is always one date and 0.5 of a day. */
  durationType: LeaveDurationType;
  /** Which half, for a half day. Null for a full day. */
  halfDayPeriod: HalfDayPeriod | null;
  /**
   * The balance the days come out of.
   *
   * The requested type for a full day. For a half day it is casual leave while that can pay
   * for it and annual leave otherwise: while pending this is the expected source, and from
   * approval on it is the final one, chosen again against the balances at that moment.
   */
  chargedLeaveType: LeaveTypeRef;
  /** The source the employee was shown when they applied. Null on requests filed before. */
  projectedChargedLeaveType: LeaveTypeRef | null;
  /** How much of it can still be changed. See {@link LeaveLockState}. */
  lockState: LeaveLockState;
  /** The employee's current team, which is what team conflicts are judged by. */
  team: { id: string; name: string } | null;
  /** An HR-authorised exception to the one-approved-per-team rule, when one was given. */
  capacityOverride: { authorizedBy: PersonSummary | null; at: string; reason: string } | null;
  urgency: LeaveUrgency;
  reason: string;
  status: LeaveRequestStatus;
  appliedAt: string | null;
  reviewedBy: PersonSummary | null;
  reviewedAt: string | null;
  reviewComment: string | null;
  /**
   * The ask to cancel this leave, once somebody has made one. Null when nobody has.
   *
   * Survives the decision either way, so a refusal can be shown to the person who asked --
   * a request that simply reverted to "approved" would leave them wondering whether it had
   * been sent at all.
   */
  cancellation: LeaveCancellation | null;
  days: LeaveRequestDay[];
  /** Where it stood against its type's notice policy when it was filed. */
  policyVerdict: LeavePolicyVerdict;
  /** Why it fell outside, in a sentence. Null unless `policyVerdict` is `OUT_OF_POLICY`. */
  outOfPolicyReason: string | null;
  /** Whether it was approved by the policy itself rather than by a person. */
  autoApproved: boolean;
  /**
   * The manager's handover question. Null when the type needs no handover, or the leave is
   * not approved and so there is nothing yet to hand over.
   */
  handover: LeaveHandover | null;
  /** The manager's proposed change, once they have made one. Null when they have not. */
  proposal: LeaveChangeProposal | null;
  /**
   * Who oversees this leave: the employee's manager, or null when that falls to HR.
   *
   * Published so a screen can say who may move or cancel it without a second call, and so
   * it can decide whether the reader is that person. Themselves, for somebody named as their
   * own manager.
   */
  manager: PersonSummary | null;
}

/**
 * Whether the work was handed over, as the manager recorded it.
 *
 * Disabled: handover tracking costs nothing and is no longer asked, so every request
 * publishes `handover: null`. The shape stays so older clients keep parsing responses.
 */
export interface LeaveHandover {
  done: boolean;
  markedBy: PersonSummary | null;
  markedAt: string | null;
}

/**
 * A change the manager has asked for on approved leave: other dates, or none at all.
 *
 * It does not take effect on its own. The manager has a view of the work that the policy
 * cannot, but moving or cancelling somebody's days off without asking them is not a decision
 * a calendar should make -- so this is a question, and the employee's answer is what changes
 * the dates or cancels the leave. The employee's own cancellation needs nobody's agreement.
 */
export interface LeaveChangeProposal {
  /** `CHANGE`: different dates. `CANCEL`: call the leave off altogether. */
  kind: 'CHANGE' | 'CANCEL';
  /** The suggested dates. Null on a cancellation, which suggests none. */
  startDate: string | null;
  endDate: string | null;
  /** Why the manager is asking. Optional for a change, required for a cancellation. */
  note: string | null;
  proposedBy: PersonSummary | null;
  proposedAt: string;
  outcome: 'PENDING' | 'ACCEPTED' | 'DECLINED';
  decidedAt: string | null;
}

/**
 * One person's leave score for a month, out of 100.
 *
 * The same shape as {@link AttendanceScore} on purpose: the two cards sit side by side, and
 * a reader comparing them should not have to work out that one runs to 100 and the other
 * does not.
 */
/* ------------------------------------------------------------------ *
 * Score adjustments
 * ------------------------------------------------------------------ */

/** The two monthly scores an administrator may correct. */
export type ScoreType = 'ATTENDANCE' | 'LEAVE';

/**
 * Each score's deductions, by name. One criterion is one kind of deduction, and it is the
 * unit an administrator adjusts: "the unauthorised absences in September cost nothing".
 */
export const SCORE_CRITERIA = {
  ATTENDANCE: ['EXCESS_LATE', 'UNAUTHORIZED_ABSENCE'],
  LEAVE: ['OUT_OF_POLICY_REQUEST', 'MISSING_HANDOVER', 'UNAPPROVED_LEAVE'],
} as const satisfies Record<ScoreType, readonly string[]>;

export type AttendanceScoreCriterion = (typeof SCORE_CRITERIA.ATTENDANCE)[number];
export type LeaveScoreCriterion = (typeof SCORE_CRITERIA.LEAVE)[number];
export type ScoreCriterion = AttendanceScoreCriterion | LeaveScoreCriterion;

export const SCORE_TYPE_VALUES = ['ATTENDANCE', 'LEAVE'] as const satisfies readonly ScoreType[];

/** Whether a criterion belongs to a score type -- `LEAVE` + `UNAUTHORIZED_ABSENCE` does not. */
export function isCriterionOf(
  scoreType: ScoreType,
  criterion: string,
): criterion is ScoreCriterion {
  return (SCORE_CRITERIA[scoreType] as readonly string[]).includes(criterion);
}

/**
 * One deduction on a score, as calculated and as it stands.
 *
 * Deductions are points taken off the 100, so they are zero or positive: an unauthorised
 * absence is `calculatedDeduction: 20`. `deduction` is what the score actually subtracts --
 * the calculated figure, or an administrator's override when there is one.
 */
export interface ScoreCriterionLine<C extends ScoreCriterion = ScoreCriterion> {
  criterion: C;
  calculatedDeduction: number;
  deduction: number;
  /** How many the records give: unauthorised absences, late arrivals past the allowance. */
  calculatedCount: number;
  /** How many the score counts -- the records' figure, or an administrator's override. */
  count: number;
  /** What one of them costs, so a changed count can be priced the same way. */
  pointsEach: number;
  /** An administrator has overridden this deduction, its count, or both, for the month. */
  adjusted: boolean;
}

/**
 * An administrator's correction to one deduction on one person's score for one month.
 *
 * It overrides the deduction and nothing else: the attendance and leave records the score was
 * calculated from are untouched, and removing the adjustment returns the score to the
 * calculation. `originalDeduction` is what the calculation said when the adjustment was last
 * saved, so the record says what was changed even if the underlying data moves on.
 */
export interface ScoreAdjustment {
  id: string;
  employee: PersonSummary;
  scoreType: ScoreType;
  /** `YYYY-MM`. */
  month: string;
  criterion: ScoreCriterion;
  originalDeduction: number;
  adjustedDeduction: number;
  /** What the records counted when the adjustment was last saved. Null on older records. */
  originalCount: number | null;
  /** The count an administrator set; null when only the points were changed. */
  adjustedCount: number | null;
  reason: string;
  adjustedBy: PersonSummary | null;
  createdAt: string;
  updatedAt: string;
}

/** What saving or removing an adjustment answers with: the adjustment, and the score after. */
export interface ScoreAdjustmentResult {
  /** Null after a removal. */
  adjustment: ScoreAdjustment | null;
  score: AttendanceScore | LeaveScore;
}

export interface LeaveScore {
  employee: PersonSummary;
  /** `YYYY-MM`, in the organisation's timezone. */
  month: string;
  /**
   * 100 minus the deductions, floored at zero -- after any administrator adjustment. Equal
   * to `calculatedScore` whenever `adjusted` is false.
   */
  score: number;
  /** What the calculation alone gives, before any adjustment. */
  calculatedScore: number;
  /** Whether any deduction this month has been overridden by an administrator. */
  adjusted: boolean;
  /** Each deduction, calculated and effective. */
  criteria: ScoreCriterionLine<LeaveScoreCriterion>[];
  /** Requests filed outside the notice policy and not since cancelled. Ten points each. */
  outOfPolicyRequestCount: number;
  /**
   * Always 0. The missing-handover deduction is disabled; the field stays so the score's
   * shape, and administrators' existing adjustments, keep working.
   */
  missingHandoverCount: number;
  /** Refused leave that was taken regardless. Twenty points each. */
  unapprovedLeaveCount: number;
  /** Days of approved leave in the month. Costs nothing -- shown so the card can say so. */
  approvedDays: number;
}

/* ------------------------------------------------------------------ *
 * Leave preview, usage, and team conflicts
 * ------------------------------------------------------------------ */

/** What the request form sends to have a request evaluated before it is filed. */
export interface LeavePreviewQuery {
  leaveTypeId: string;
  startDate: string;
  endDate: string;
  durationType: LeaveDurationType;
  halfDayPeriod?: HalfDayPeriod | undefined;
}

/** One calendar month of a monthly allowance, as a request would leave it. */
export interface LeaveMonthlyAllowance {
  /** `YYYY-MM`. */
  month: string;
  limitDays: number;
  /** Pending and approved days already counted against the month. */
  usedDays: number;
  /** What this request would add. */
  requestedDays: number;
  /** What would be left once it is counted. Negative means it is over. */
  remainingDays: number;
  exceeded: boolean;
}

/** Other members of your team away on the dates you picked. Names and dates only. */
export interface LeaveTeamConflictNotice {
  teamName: string;
  approved: { employeeName: string; dates: string[] }[];
  pending: { employeeName: string; dates: string[] }[];
  /** The coordination warning, present when somebody is already approved on those dates. */
  message: string | null;
}

/**
 * The server's evaluation of a request that has not been filed yet.
 *
 * The form shows this rather than working anything out itself, so the deduction source, the
 * allowance and the warnings it displays are the same rules the server will apply.
 */
export interface LeavePreview {
  requestedDays: number;
  durationType: LeaveDurationType;
  halfDayPeriod: HalfDayPeriod | null;
  /** Where the days would come from, or null when no balance can cover them. */
  chargedLeaveType: LeaveTypeRef | null;
  /** The sentence that explains it, e.g. "…will be deducted from Casual Leave…". */
  deductionMessage: string;
  /** The balance that would pay, before and after this request's reservation. */
  balance: { leaveTypeName: string; availableDays: number; afterDays: number } | null;
  /** The months this request touches, for a type with a monthly cap. Null otherwise. */
  monthlyAllowance: { leaveTypeName: string; months: LeaveMonthlyAllowance[] } | null;
  policy: {
    verdict: LeavePolicyVerdict;
    reason: string | null;
    /** Points the request would cost on the leave score, whatever HR decides. */
    scoreImpact: number;
  };
  teamConflict: LeaveTeamConflictNotice | null;
  /** Why the server would refuse it. Empty when it can be submitted. */
  blockers: { code: string; message: string }[];
}

/** One chargeable day of one request, for the usage table. */
export interface LeaveUsageRecord {
  requestId: string;
  date: string;
  leaveTypeName: string;
  durationType: LeaveDurationType;
  halfDayPeriod: HalfDayPeriod | null;
  /** The balance it came out of -- or, while pending, is expected to. */
  chargedLeaveTypeName: string;
  amount: number;
  status: LeaveRequestStatus;
}

/**
 * An employee's leave year, already added up.
 *
 * Totals count approved, uncancelled leave only. Pending days are reported separately as
 * what would be consumed if HR approves, and rejected or cancelled requests are listed in
 * `records` but never counted.
 */
export interface LeaveUsageSummary {
  leaveYear: number;
  fullDayCount: number;
  halfDayCount: number;
  consumedDays: number;
  pendingDays: number;
  byType: {
    leaveTypeId: string;
    leaveTypeName: string;
    leaveTypeCode: string;
    color: string;
    consumedDays: number;
    pendingDays: number;
  }[];
  records: LeaveUsageRecord[];
}

/** One request inside a team conflict group. */
export interface LeaveConflictEntry {
  requestId: string;
  employee: PersonSummary;
  leaveTypeName: string;
  durationType: LeaveDurationType;
  halfDayPeriod: HalfDayPeriod | null;
  status: LeaveRequestStatus;
  startDate: string;
  endDate: string;
  requestedDays: number;
  lockState: LeaveLockState;
  /** This request was approved under an HR-authorised capacity exception. */
  capacityOverride: boolean;
}

/**
 * Requests from one team that overlap on the same date or run of dates.
 *
 * Consecutive dates holding exactly the same active requests are merged into one range, so a
 * week-long clash is one group rather than five.
 */
export interface LeaveConflictGroup {
  /** Stable for the life of the group's membership: team, range, and request ids. */
  key: string;
  teamId: string;
  teamName: string;
  startDate: string;
  endDate: string;
  dates: string[];
  pendingCount: number;
  approvedCount: number;
  /** Rejected or cancelled requests that once overlapped, for context. Never counted. */
  closedCount: number;
  /** More than one approved request overlaps, which only an HR exception allows. */
  capacityExceeded: boolean;
  hasOverride: boolean;
  requests: LeaveConflictEntry[];
}

/** HR keeping one approved request and rejecting the conflicting pending ones. */
export interface ResolveTeamConflictBody {
  retainedRequestId: string;
  /** Exactly the requests the confirmation dialog listed. */
  rejectRequestIds: string[];
  reason?: string;
}

export interface ResolveTeamConflictResult {
  retained: LeaveRequest;
  rejected: LeaveRequest[];
}

/** Approving a request, optionally past the team capacity rule. */
export interface ApproveLeaveRequestBody {
  /** Explicitly authorise approval although a team-mate is already approved. */
  overrideTeamCapacity?: boolean;
  /** Required with `overrideTeamCapacity`. */
  overrideReason?: string;
}

/** A team: the group leave conflicts are judged within. Membership is one team at a time. */
export interface Team {
  id: string;
  name: string;
  description: string | null;
  isActive: boolean;
  memberCount: number;
  members: PersonSummary[];
  createdAt: string;
}

/** Where a request to cancel approved leave stands. */
export interface LeaveCancellation {
  requestedAt: string;
  /** Optional: giving days back rarely needs justifying. */
  reason: string | null;
  /**
   * `PENDING` until HR rules on it. `REFUSED` means the leave still stands, which is why
   * this is published rather than inferred from the request reverting to approved.
   */
  outcome: 'PENDING' | 'APPROVED' | 'REFUSED';
  reviewedBy: PersonSummary | null;
  reviewedAt: string | null;
  /** Optional when allowing it, required when refusing it. */
  comment: string | null;
}

/** The employee dashboard, assembled server-side so one request paints the screen. */
/**
 * The line on the dashboard's quotation strip.
 *
 * Chosen by the business date from the active rows in `quotes`, so the whole organisation
 * reads the same one on the same day and a different one tomorrow.
 *
 * Both fields are bare: no quotation marks around the text, no dash before the author. Those
 * are typography and the banner draws them -- a row typed with them would render them twice.
 */
export interface DailyQuote {
  text: string;
  author: string;
}

export interface EmployeeDashboard {
  today: TodayAttendance;
  balances: LeaveBalance[];
  lastWorkingDays: AttendanceDay[];
  workforce: WorkforceStatus;
  /**
   * Who arrived late today -- for HR and administrators only, and `null` for everybody else.
   *
   * Null rather than an empty list, because the two are different answers: an empty list
   * means everybody was on time, while null means this viewer is not shown other people's
   * arrival times at all. A client that conflated them would tell an employee the office had
   * been punctual on a morning half of it was late.
   *
   * The panel names colleagues and says how far past their own threshold each of them was,
   * which is a manager's view of somebody's record rather than a shared fact about the day.
   * The workforce board beside it stays open to everyone -- "who is in right now" is what
   * anybody needs in order to find a colleague -- and your own lateness is on your own card.
   */
  lateToday: LateArrivalsToday | null;
  /**
   * Today's quotation for the strip below the cards, or null when none are configured.
   *
   * Null rather than a fallback line, so an empty `quotes` table -- a database the seed has
   * not run against -- shows as a missing strip rather than as a hard-coded quotation
   * pretending to be the configured one.
   */
  quote: DailyQuote | null;
}

/** The Team Operations header tiles. */
export interface TeamMetrics {
  headCount: number;
  presentToday: number;
  pendingLeaves: number;
}

export interface TeamDashboard {
  metrics: TeamMetrics;
  pendingLeaveRequests: LeaveRequest[];
  workforce: WorkforceStatus;
  /** Null for a reviewer who may decide on leave but not see who arrived late. */
  lateToday: LateArrivalsToday | null;
}

export interface AuditLogEntry {
  id: string;
  actor: PersonSummary | null;
  action: string;
  entityType: string;
  entityId: string | null;
  createdAt: string;
}

/* ------------------------------------------------------------------ *
 * Announcements
 * ------------------------------------------------------------------ */

export type AnnouncementCategory = 'GENERAL' | 'POLICY' | 'EVENT' | 'URGENT';

/** Who a broadcast or event is addressed to. */
export type AudienceScope = 'ALL' | 'DEPARTMENT';

/**
 * Derived from `publishAt`, never stored: a draft has no release time, a scheduled
 * announcement's lies in the future, and a live one's has passed. Computing it on read is
 * what stops a scheduled item reporting the wrong state the moment its time arrives.
 */
export type AnnouncementStatus = 'DRAFT' | 'SCHEDULED' | 'LIVE' | 'ARCHIVED';

/**
 * Where something dated sits relative to today, in the organisation's timezone.
 *
 * Shared by announcements and company events, and derived on every read from the dates the
 * row already stores -- never persisted, so it cannot go stale overnight:
 *
 *   today before the first day   -> UPCOMING
 *   today within the span        -> CURRENT
 *   today after the last day     -> PAST
 *
 * A different question from {@link AnnouncementStatus}, which is about whether an
 * announcement has been released. A released announcement about next Friday's meeting is
 * `LIVE` and `UPCOMING` at once.
 */
export type LifecycleStatus = 'UPCOMING' | 'CURRENT' | 'PAST';

export const LIFECYCLE_VALUES = [
  'UPCOMING',
  'CURRENT',
  'PAST',
] as const satisfies readonly LifecycleStatus[];

export interface Announcement {
  id: string;
  title: string;
  category: AnnouncementCategory;
  body: string;
  /** First line or so of `body`, for the list. Derived, so it cannot drift from it. */
  summary: string;
  audienceScope: AudienceScope;
  departmentId: string | null;
  /** Resolved department name, or "All Employees" for an organisation-wide broadcast. */
  audienceLabel: string;
  status: AnnouncementStatus;
  /** Null while it is still a draft. */
  publishAt: string | null;
  /**
   * The first day the announcement is about, as `YYYY-MM-DD`. Null means the day it is
   * released: most announcements are news on the day they go out.
   */
  effectiveFrom: string | null;
  /** The last day it is about. Null means a single day. */
  effectiveUntil: string | null;
  /**
   * Upcoming, current or past, from the effective days above. Null for a draft with no
   * effective date yet, which is not about any day until it is given one or released.
   */
  lifecycle: LifecycleStatus | null;
  archivedAt: string | null;
  createdBy: PersonSummary | null;
  createdAt: string;
  updatedAt: string;
}

/* ------------------------------------------------------------------ *
 * Polls
 * ------------------------------------------------------------------ */

/**
 * Derived from the two timestamps, never stored: a poll is closed once somebody closes it or
 * once its deadline passes, and both readings are taken when the row is read. A stored status
 * would be wrong from the instant a deadline passed until something got round to fixing it.
 */
export type PollStatus = 'OPEN' | 'CLOSED' | 'ARCHIVED';

/** One answer, with how many people chose it. */
export interface PollOptionResult {
  id: string;
  label: string;
  votes: number;
  /**
   * Whole-number percentage of the votes cast.
   *
   * Computed on the server by largest remainder, so the options of a poll with any votes at
   * all sum to exactly 100 -- rounding each share independently is what produces the 99% and
   * 101% totals that make a result look broken. Zero for every option while nobody has voted:
   * an untouched poll has measured nothing, and an even split would report a result nobody
   * gave.
   */
  share: number;
  displayOrder: number;
}

/**
 * A question put to the organisation, with its running result.
 *
 * Organisation-wide by design, unlike an announcement, which can be addressed to one
 * department: a percentage is only meaningful if the reader knows who was asked, so the
 * audience is always everybody.
 *
 * Individual answers are never published. `myOptionId` tells the reader what they themselves
 * chose -- they are entitled to that, and the screen has to show it -- but no field reports
 * how anybody else voted. A workplace poll whose individual answers are visible to management
 * measures what people will be seen saying rather than what they think.
 */
export interface Poll {
  id: string;
  question: string;
  description: string | null;
  status: PollStatus;
  options: PollOptionResult[];
  /** People who answered, which is also the base every `share` is a percentage of. */
  totalVotes: number;
  /** What the reader chose, or null if they have not voted. */
  myOptionId: string | null;
  /** When voting stops on its own. Null for a poll that runs until it is closed by hand. */
  closesAt: string | null;
  closedAt: string | null;
  /** Whether the reader may still cast or change a vote, given the poll's state. */
  canVote: boolean;
  /**
   * Whether the question and its options may still be edited.
   *
   * False as soon as anybody votes. Rewording an answer somebody has already chosen changes
   * what their vote meant, and no record would show that it had happened.
   */
  editable: boolean;
  /** Who asked. Shown on the poll: a question reads differently depending on who is asking. */
  createdBy: PersonSummary | null;
  createdAt: string;
  updatedAt: string;
}

/* ------------------------------------------------------------------ *
 * Calendar
 * ------------------------------------------------------------------ */

/**
 * The four things the calendar plots.
 *
 * Only `COMPANY_EVENT` has a table of its own. `LEAVE` is read from approved leave
 * requests, `HOLIDAY` from the holiday table, and `ANNIVERSARY` is computed from each
 * employee's joining date, so none of them can fall out of step with its source.
 */
/**
 * `WEEKEND` is derived, not stored. It comes from the working days on the attendance
 * policy version in force on that date, so a month either side of a policy change shows
 * each week the weekend it actually had.
 */
export type CalendarEntryKind = 'LEAVE' | 'HOLIDAY' | 'COMPANY_EVENT' | 'ANNIVERSARY' | 'WEEKEND';

/**
 * One row on the calendar, whatever produced it.
 *
 * `sourceId` identifies the row in its own table and is only editable for a company
 * event -- the other kinds are managed where they live, which is why `editable` is stated
 * rather than inferred from the kind by each client.
 */
export interface CalendarEntry {
  id: string;
  kind: CalendarEntryKind;
  /** What the chip reads, e.g. "Elena (Annual)" or "Strategy Meeting". */
  title: string;
  startDate: string;
  endDate: string;
  startTime: string | null;
  endTime: string | null;
  location: string | null;
  description: string | null;
  /** Hex colour: the leave type's own for leave, otherwise the kind's. */
  color: string;
  audienceLabel: string | null;
  /** The person a leave or anniversary entry belongs to. Null for events and holidays. */
  person: PersonSummary | null;
  sourceId: string;
  editable: boolean;
}

export interface CompanyEvent {
  id: string;
  title: string;
  description: string | null;
  startDate: string;
  endDate: string;
  startTime: string | null;
  endTime: string | null;
  location: string | null;
  visibilityScope: AudienceScope;
  departmentId: string | null;
  audienceLabel: string;
  /** Upcoming, current or past, from `startDate` and `endDate`. */
  lifecycle: LifecycleStatus;
  cancelledAt: string | null;
  createdBy: PersonSummary | null;
  createdAt: string;
}

/* ------------------------------------------------------------------ *
 * Notifications
 * ------------------------------------------------------------------ */

export type NotificationCategory =
  'LEAVE' | 'ANNOUNCEMENT' | 'CALENDAR' | 'ATTENDANCE' | 'WORKFORCE';

export type NotificationType =
  | 'LEAVE_REQUESTED'
  | 'LEAVE_APPROVED'
  | 'LEAVE_REJECTED'
  | 'LEAVE_CANCELLED'
  | 'ANNOUNCEMENT_PUBLISHED'
  | 'ANNOUNCEMENT_SCHEDULED'
  | 'EVENT_CREATED'
  | 'EVENT_CANCELLED'
  | 'HOLIDAY_DECLARED'
  | 'CLOCKED_IN'
  | 'CLOCKED_OUT'
  | 'ARRIVED_LATE'
  | 'EMPLOYEE_JOINED'
  | 'SIGNUP_REQUESTED';

export interface Notification {
  id: string;
  category: NotificationCategory;
  type: NotificationType;
  title: string;
  body: string | null;
  /** What to open when clicked. The target may since have been removed. */
  entityType: string | null;
  entityId: string | null;
  actor: PersonSummary | null;
  /** Set once the bell has been opened with this in view; clears the badge. */
  seenAt: string | null;
  /** Set once the item itself was opened; clears the highlight. */
  readAt: string | null;
  createdAt: string;
}

/**
 * The two counts the interface shows, which answer different questions.
 *
 * `unseen` is the number on the bell: it means "there is something you have not been
 * told about", so opening the bell clears it. `byCategory` is unread per section, which
 * means "there is something here you have not dealt with" and only clears when you visit
 * the section. Using one number for both would make a glance at the bell wipe every
 * sidebar count too.
 */
export interface NotificationCounts {
  unseen: number;
  unread: number;
  byCategory: Record<NotificationCategory, number>;
}

/**
 * A live attendance change, pushed but never stored.
 *
 * The workforce board shows current state, so this redraws it and is then discarded --
 * which is why clock-ins can be broadcast to everyone without accumulating rows.
 */
export interface PresenceUpdate {
  userId: string;
  employeeName: string;
  direction: 'IN' | 'OUT';
  at: string;
  status: string | null;
}

/**
 * Who signs off one person's leave.
 *
 * `SELF` is somebody set as their own manager, which the organisation uses for the people
 * nobody sits above. It is the one case where a person decides their own request, and it is
 * deliberate rather than a gap: an administrator has to name them as their own manager for it
 * to happen, and every other self-review is still refused.
 */
export type LeaveApproverKind = 'MANAGER' | 'SELF' | 'HR';

/** One person's reporting line, as every screen that shows a person needs it. */
export interface ManagerSummary {
  kind: LeaveApproverKind;
  /**
   * The manager themselves. Null when leave falls to HR, which is what happens for anybody
   * with no manager named.
   */
  manager: PersonSummary | null;
  /** How many people report to the person being described. Zero for most of an organisation. */
  reportCount: number;
}

/**
 * Where one person stands today.
 *
 * `STILL_IN` and `LEFT` are both *present* -- the difference is only whether a session is
 * open. That distinction is the whole reason this is not a boolean: counting presence by
 * open sessions made the office look empty by evening, because everybody who had gone home
 * stopped being present the moment they clocked out.
 *
 * Arriving beats leave, deliberately. Somebody who clocks in on a day they had booked off
 * worked that day, and recording them as away would lose the fact.
 *
 * `NOT_EXPECTED` is somebody whose own policy does not roster them today, or a public
 * holiday. They are neither present nor missing, and belong in no count.
 */
export type TodayState = 'STILL_IN' | 'LEFT' | 'ON_LEAVE' | 'NOT_CHECKED_IN' | 'NOT_EXPECTED';

export interface TodayMember {
  employee: PersonSummary;
  state: TodayState;
  firstClockInAt: string | null;
  lastClockOutAt: string | null;
  /** The leave type when they are away, whatever their state. */
  leaveTypeName: string | null;
  /** True for an arrival past their own "late after". Only ever on a present member. */
  late: boolean;
  /** Minutes past that threshold, when it is known. */
  minutesLate: number | null;
  /** Their shift start today, e.g. "08:30". Null when no policy covers them. */
  shiftStartTime: string | null;
}

/**
 * The four figures at the top of the dashboard.
 *
 * `expected` is derived rather than counted separately, and always equals
 * `present + notCheckedIn`. That is what makes the cards reconcile: everybody expected to
 * work either turned up or did not. People on approved leave are outside it -- they were
 * excused, so counting them as a shortfall would report a fully staffed day as understaffed.
 *
 * `late` is a subset of `present`, never a fifth group. Somebody who arrives at ten is
 * present *and* late, and adding the four numbers together is not meant to give the head
 * count -- which is why the card says "of the N present" rather than standing alone.
 */
export interface TodayCounts {
  /** Rostered and not excused, plus anybody who turned up regardless. */
  expected: number;
  /** Clocked in at least once: still here, or here and gone home. */
  present: number;
  stillIn: number;
  left: number;
  onLeave: number;
  /** How many of the present arrived late. */
  late: number;
  /** Expected, not on leave, and no clock-in. The real absence list. */
  notCheckedIn: number;
}

/** Current exceptions worth acting on, as the dashboard panel reads them. */
export interface TodayAttention {
  /**
   * Expected today, past their own shift start, and still not clocked in.
   *
   * Measured against each person's own shift rather than a single office-wide time, so
   * somebody who starts at eleven is not flagged at nine.
   */
  missing: TodayMember[];
  /** Days the system had to close because nobody clocked out, awaiting a correction. */
  reviewCount: number;
  /** Google signups waiting for somebody to admit or reject them. */
  signupCount: number;
}

/**
 * Today across the whole workforce: the figures, the people behind them, and what needs
 * doing. For the people who may read everybody's attendance.
 */
export interface TodayOverview {
  /** `YYYY-MM-DD` in the organisation's timezone, so "today" is unambiguous. */
  date: string;
  /** Named when today is a public holiday, which is why nobody is rostered. */
  holidayName: string | null;
  counts: TodayCounts;
  /** Everybody, including those not rostered today, so the roster is never a partial list. */
  members: TodayMember[];
  attention: TodayAttention;
}

/**
 * One person's attendance for one month, as a figure out of 100.
 *
 * Derived on every request rather than stored, which is what keeps it honest: an HR
 * correction to a past day changes the score at once, where a stored total would keep the old
 * number until somebody noticed. Nothing has to run at the turn of the month either -- the
 * score is a question about a month, so asking about a different month is the whole of the
 * reset.
 */
export interface AttendanceScore {
  /** Present on the organisation-wide list; the employee's own card already knows who. */
  employee: PersonSummary;
  /** `YYYY-MM`, in the organisation's timezone. */
  month: string;
  /**
   * 100 minus the deductions, floored at zero -- after any administrator adjustment. Equal
   * to `calculatedScore` whenever `adjusted` is false.
   */
  score: number;
  /** What the calculation alone gives, before any adjustment. */
  calculatedScore: number;
  /** Whether any deduction this month has been overridden by an administrator. */
  adjusted: boolean;
  /** Each deduction, calculated and effective. */
  criteria: ScoreCriterionLine<AttendanceScoreCriterion>[];
  /** Every late arrival, allowance included. */
  lateCount: number;
  /** The ones past the allowance, which are the ones that cost anything. */
  excessLateCount: number;
  /** Working days missed with no leave asked for, or marked by the manager. Twenty each. */
  unauthorizedAbsenceCount: number;
  /** How many late arrivals the policy forgives, so the card can say so. */
  freeLateAllowance: number;
  /**
   * The first day of the month that was scored, `YYYY-MM-DD`.
   *
   * Usually the first of the month. Later when the person joined partway through, or when
   * the month straddles the day the score went live: nothing before that day is counted,
   * because the days were lived before anybody was told they would be scored.
   */
  countedFrom: string;
}
