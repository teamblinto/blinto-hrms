import type {
  EmployeeType,
  EntitlementRunSummary,
  Announcement,
  ApiKey,
  ApproveSignupInput,
  CreateEmployeeInput,
  AttendanceDay,
  AttendancePolicy,
  AttendanceScore,
  AuthenticatedUser,
  AuthSessionResponse,
  CalendarEntry,
  CompanyEvent,
  LifecycleStatus,
  CreateApiKeyInput,
  CreatedApiKey,
  EmployeeDashboard,
  GoogleSignInResponse,
  Holiday,
  LateReport,
  ApproveLeaveRequestBody,
  HalfDayPeriod,
  LeaveBalance as ApiLeaveBalance,
  LeaveAutoApproval,
  LeaveConflictGroup,
  LeaveDurationType,
  LeavePreview,
  LeavePreviewQuery,
  LeaveUsageSummary,
  ResolveTeamConflictBody,
  ResolveTeamConflictResult,
  Team,
  LeaveOutcome,
  LeavePolicyTier,
  LeaveRequest as ApiLeaveRequest,
  LeaveRequestSummary,
  LeaveScore,
  LeaveType,
  NamedOption,
  Notification,
  NotificationCategory,
  NotificationCounts,
  Onboarding,
  OnboardingResponse,
  OnboardingSummary,
  OrganizationSettings,
  PaginatedResponse,
  ScoreAdjustment,
  ScoreAdjustmentResult,
  ScoreCriterion,
  ScoreType,
  PendingSignup,
  PermissionChange,
  PersonSummary,
  PolicyBreakInput,
  Poll,
  PurgeEmployeeResult,
  ReminderSettings,
  Role,
  SaveOnboardingInput,
  TeamGroupBulkInviteResult,
  TeamGroupHealth,
  TeamGroupStatus,
  SessionUser,
  TeamDashboard,
  TelegramConnectLink,
  TelegramGroupLink,
  TelegramLinkStatus,
  TodayAttendance,
  TodayOverview,
  UserPermissions,
  UserStatus,
  WorkforceStatus,
} from '@repo/types';

import { apiRequest, downloadFile } from '@/lib/api-client';

/**
 * Every call the client makes, in one place.
 *
 * Screens go through the hooks in `data/queries.ts` rather than calling these directly;
 * keeping the raw calls separate means the URL and shape of an endpoint is stated once.
 */

export const authApi = {
  login: (email: string, password: string): Promise<AuthSessionResponse> =>
    apiRequest('/auth/login', { method: 'POST', body: { email, password } }),

  me: (signal?: AbortSignal): Promise<SessionUser> =>
    apiRequest('/auth/me', signal ? { signal } : {}),

  logout: (): Promise<{ success: true }> => apiRequest('/auth/logout', { method: 'POST' }),

  changePassword: (currentPassword: string, newPassword: string): Promise<AuthSessionResponse> =>
    apiRequest('/auth/change-password', {
      method: 'POST',
      body: { currentPassword, newPassword },
    }),

  /**
   * Public: somebody signing up for the first time has no session yet.
   *
   * Resolves either to a full session -- cookies are already set by the time this returns --
   * or to a `PENDING_APPROVAL` body, which carries no session at all.
   */
  google: (idToken: string): Promise<GoogleSignInResponse> =>
    apiRequest('/auth/google', { method: 'POST', body: { idToken } }),

  /** Adds a first password to an account that has only ever used Google. */
  setPassword: (newPassword: string): Promise<AuthenticatedUser> =>
    apiRequest('/auth/set-password', { method: 'POST', body: { newPassword } }),
};

export const attendanceApi = {
  clockIn: (): Promise<TodayAttendance> => apiRequest('/attendance/clock-in', { method: 'POST' }),
  clockOut: (): Promise<TodayAttendance> => apiRequest('/attendance/clock-out', { method: 'POST' }),
  today: (): Promise<TodayAttendance> => apiRequest('/attendance/me/today'),
  recent: (): Promise<AttendanceDay[]> => apiRequest('/attendance/me/recent'),
  workforce: (): Promise<WorkforceStatus> => apiRequest('/attendance/workforce'),

  /**
   * Late arrivals for one calendar month. Admin and HR only.
   *
   * Any month there are records for: attendance history is never pruned, so a report on a
   * month from two years ago answers exactly what it would have then.
   */
  lateReport: (month: string): Promise<LateReport> =>
    apiRequest('/attendance/late-report', { query: { month } }),

  /**
   * One employee's attendance over a range. HR and administrators only.
   *
   * Deliberately separate from `/attendance/me/history`: reading a colleague's daily arrival
   * times needs `attendance:read:any`, which an employee does not hold. The workforce board
   * shows who is in right now and is open to everyone; this is a different question.
   */
  historyFor: (userId: string, from: string, to: string): Promise<AttendanceDay[]> =>
    apiRequest(`/attendance/users/${userId}`, { query: { from, to } }),

  /**
   * Sets when an employee clocked in on a day, `HH:MM` in the office's timezone. For whoever
   * holds `attendance:correct`; the day is judged on time, in grace, or late again.
   */
  adjustClockIn: (userId: string, date: string, time: string): Promise<AttendanceDay> =>
    apiRequest(`/attendance/users/${userId}/days/${date}/clock-in`, {
      method: 'PUT',
      body: { time },
    }),
};

export interface CreateLeaveRequestBody {
  leaveTypeId: string;
  startDate: string;
  endDate: string;
  reason: string;
  urgency?: 'REGULAR' | 'EMERGENCY';
  durationType?: LeaveDurationType;
  halfDayPeriod?: HalfDayPeriod | null;
  submit?: boolean;
}

export interface UpdateLeaveRequestBody {
  leaveTypeId?: string;
  startDate?: string;
  endDate?: string;
  reason?: string;
  urgency?: 'REGULAR' | 'EMERGENCY';
  durationType?: LeaveDurationType;
  halfDayPeriod?: HalfDayPeriod | null;
}

/**
 * What the leave history screen narrows by.
 *
 * The dates are an overlap window rather than a range the request must sit inside: a leave
 * spanning the end of a month belongs to both, and somebody asking about September means to
 * see it.
 */
export interface LeaveHistoryFilters {
  page?: number;
  pageSize?: number;
  userId?: string | undefined;
  /** Part of a first or last name. */
  search?: string | undefined;
  leaveTypeId?: string | undefined;
  status?: ApiLeaveRequest['status'] | undefined;
  /**
   * A finer answer than `status`, and what the cards above the history send.
   *
   * It separates leave the policy approved on the spot from leave HR agreed to, and a
   * request withdrawn while it waited from leave that was granted and then called off. The
   * server treats it as replacing `status`, not narrowing it.
   */
  outcome?: LeaveOutcome | undefined;
  from?: string | undefined;
  to?: string | undefined;
  /**
   * When the request was filed, as a half-open window: `filedFrom` inclusive, `filedTo`
   * exclusive. Full instants, because the boundary is midnight where the reader is.
   *
   * A different question from `from`/`to`, which are about the absence. This is what lets
   * one day's card on the employee-leaves page export exactly the day it is showing.
   */
  filedFrom?: string | undefined;
  filedTo?: string | undefined;
  /** Everybody you may see except yourself, and no drafts: the Employee Leaves page. */
  others?: boolean | undefined;
}

export const leaveApi = {
  myBalances: (): Promise<ApiLeaveBalance[]> => apiRequest('/leave/balances/me'),

  /**
   * The leave types the signed-in employee may apply for.
   *
   * Narrower than the configuration list, which is everything the organisation has: an
   * employment type can restrict what it opens, and a probationer is given sick leave alone.
   */
  availableTypes: (): Promise<LeaveType[]> => apiRequest('/leave/types/available'),

  balancesFor: (userId: string): Promise<ApiLeaveBalance[]> =>
    apiRequest(`/leave/balances/${userId}`),

  /**
   * One employee's own requests.
   *
   * `userId` is required rather than optional, and that is the fix for a real bug: the list
   * endpoint returns *everybody* when no filter is given and the caller holds
   * `leave:read:any`, so omitting it showed HR and administrators the whole organisation's
   * leave on a screen headed "My Leaves". Making the parameter mandatory means a call site
   * cannot forget it again.
   */
  myRequests: (
    userId: string,
    page = 1,
    pageSize = 20,
  ): Promise<PaginatedResponse<ApiLeaveRequest>> =>
    apiRequest('/leave/requests', { query: { userId, page, pageSize } }),

  /**
   * The organisation's leave history, filtered. HR and administrators only.
   *
   * The same endpoint as {@link myRequests} and the same scoping rule behind it: without
   * `leave:read:any` the server narrows the result to the caller whatever is asked for, so
   * this cannot be used to widen anybody's view by omitting a parameter.
   */
  history: (filters: LeaveHistoryFilters = {}): Promise<PaginatedResponse<ApiLeaveRequest>> =>
    apiRequest('/leave/requests', {
      query: {
        page: filters.page ?? 1,
        pageSize: filters.pageSize ?? 20,
        userId: filters.userId,
        search: filters.search,
        leaveTypeId: filters.leaveTypeId,
        status: filters.status,
        outcome: filters.outcome,
        from: filters.from,
        to: filters.to,
        filedFrom: filters.filedFrom,
        filedTo: filters.filedTo,
        others: filters.others ? 'true' : undefined,
      },
    }),

  /**
   * How the same filtered history breaks down, for the cards above it.
   *
   * The outcome is deliberately not sent: every card is counted under the filters that are
   * actually set, so choosing one card does not empty the others.
   */
  summary: (filters: LeaveHistoryFilters = {}): Promise<LeaveRequestSummary> =>
    apiRequest('/leave/requests/summary', {
      query: {
        userId: filters.userId,
        search: filters.search,
        leaveTypeId: filters.leaveTypeId,
        from: filters.from,
        to: filters.to,
        others: filters.others ? 'true' : undefined,
      },
    }),

  /** One request in full, for whoever may read it: its owner, their manager, HR. */
  request: (id: string): Promise<ApiLeaveRequest> => apiRequest(`/leave/requests/${id}`),

  pending: (): Promise<ApiLeaveRequest[]> => apiRequest('/leave/requests/pending'),

  /** Approved leave the caller oversees: their reports', soonest first, last thirty days in. */
  overseen: (): Promise<ApiLeaveRequest[]> => apiRequest('/leave/requests/overseen'),

  create: (body: CreateLeaveRequestBody): Promise<ApiLeaveRequest> =>
    apiRequest('/leave/requests', { method: 'POST', body }),

  /** Only while the request is still a draft or pending, and only your own. */
  update: (id: string, body: UpdateLeaveRequestBody): Promise<ApiLeaveRequest> =>
    apiRequest(`/leave/requests/${id}`, { method: 'PATCH', body }),

  /** Approving says yes and nothing else, so it sends nothing. Rejecting carries the reason. */
  /**
   * Approves a pending request. With `overrideTeamCapacity` and a reason it goes ahead even
   * though a team-mate already holds approved leave on those dates -- an explicit exception.
   */
  approve: (id: string, body: ApproveLeaveRequestBody = {}): Promise<ApiLeaveRequest> =>
    apiRequest(`/leave/requests/${id}/approve`, { method: 'POST', body }),

  /**
   * What the server would do with a request that has not been filed: days, which balance
   * pays, the monthly allowance, the notice verdict, team-mates away, and any refusal.
   */
  preview: (query: LeavePreviewQuery): Promise<LeavePreview> =>
    apiRequest('/leave/requests/preview', {
      query: {
        leaveTypeId: query.leaveTypeId,
        startDate: query.startDate,
        endDate: query.endDate,
        durationType: query.durationType,
        halfDayPeriod: query.halfDayPeriod,
      },
    }),

  /** The signed-in employee's leave year, added up by the server. */
  myUsage: (leaveYear?: number): Promise<LeaveUsageSummary> =>
    apiRequest('/leave/usage/me', { query: leaveYear ? { leaveYear } : {} }),

  /** Overlapping requests from one team, grouped. HR and administrators. */
  teamConflicts: (
    query: { from?: string; to?: string; teamId?: string } = {},
  ): Promise<LeaveConflictGroup[]> => apiRequest('/leave/team-conflicts', { query }),

  /** The conflict groups one request belongs to. HR and administrators. */
  requestConflicts: (id: string): Promise<LeaveConflictGroup[]> =>
    apiRequest(`/leave/requests/${id}/conflicts`),

  /** Keep one approved request and reject exactly the listed conflicting pending ones. */
  resolveTeamConflict: (body: ResolveTeamConflictBody): Promise<ResolveTeamConflictResult> =>
    apiRequest('/leave/team-conflicts/resolve', { method: 'POST', body }),

  reject: (id: string, comment: string): Promise<ApiLeaveRequest> =>
    apiRequest(`/leave/requests/${id}/reject`, { method: 'POST', body: { comment } }),

  /**
   * Recalculates annual leave entitlements now rather than waiting for the hourly pass.
   *
   * Recomputes rather than accumulates, so pressing it twice changes nothing the second time
   * -- which is what makes it safe to offer as a button rather than behind a warning.
   */
  recalculateEntitlements: (): Promise<EntitlementRunSummary> =>
    apiRequest('/leave/entitlements/recalculate', { method: 'POST' }),

  /**
   * Records leave taken before this system existed. Administrators only.
   *
   * A figure rather than a change, so sending it twice sets the same number twice and a
   * correction is simply the right value.
   */
  setOpeningUsed: (body: {
    userId: string;
    leaveTypeId: string;
    days: number;
    leaveYear?: number;
  }): Promise<ApiLeaveBalance[]> =>
    apiRequest(`/leave/balances/${body.userId}/opening`, {
      method: 'PUT',
      body: { leaveTypeId: body.leaveTypeId, days: body.days, leaveYear: body.leaveYear },
    }),

  /**
   * Asks to cancel approved leave. The days stay spent until HR rules on it.
   *
   * Separate from `cancel`, which withdraws a request nobody has decided yet -- the server
   * refuses that path for approved leave, because releasing granted days is a decision.
   */
  requestCancellation: (id: string, reason?: string): Promise<ApiLeaveRequest> =>
    apiRequest(`/leave/requests/${id}/request-cancellation`, {
      method: 'POST',
      body: { reason },
    }),

  /** Allows a cancellation: the leave is cancelled and its days come back. HR and Admin. */
  approveCancellation: (id: string, comment?: string): Promise<ApiLeaveRequest> =>
    apiRequest(`/leave/requests/${id}/cancellation/approve`, {
      method: 'POST',
      body: { comment },
    }),

  /** Refuses one; the leave stands. A reason is required. HR and Admin. */
  rejectCancellation: (id: string, comment: string): Promise<ApiLeaveRequest> =>
    apiRequest(`/leave/requests/${id}/cancellation/reject`, {
      method: 'POST',
      body: { comment },
    }),

  /**
   * Sets an employee's leave allowance by hand. Administrators only.
   *
   * `days: null` hands the allowance back to the rule that would otherwise apply; zero is a
   * real allowance of no days. Sent explicitly either way, because the server refuses an
   * absent figure rather than reading it as "clear".
   */
  setAllocation: (body: {
    userId: string;
    leaveTypeId: string;
    days: number | null;
    leaveYear?: number;
  }): Promise<ApiLeaveBalance[]> =>
    apiRequest(`/leave/balances/${body.userId}/allocation`, {
      method: 'PUT',
      body: { leaveTypeId: body.leaveTypeId, days: body.days, leaveYear: body.leaveYear },
    }),

  /**
   * Cancels your own request or leave, immediately, as long as it has not started.
   *
   * Approved leave included: giving days back needs nobody's agreement. Leave that has
   * started or finished is history, and the server refuses it.
   */
  cancel: (id: string): Promise<ApiLeaveRequest> =>
    apiRequest(`/leave/requests/${id}/cancel`, { method: 'POST' }),

  /*
   * The manager's controls over approved leave. All three are refused for anybody but the
   * employee's own manager -- HR is told about the leave, not put in charge of it.
   */

  /** Suggests different dates. Nothing moves until the employee accepts. */
  proposeChange: (
    id: string,
    body: { startDate: string; endDate: string; note?: string },
  ): Promise<ApiLeaveRequest> =>
    apiRequest(`/leave/requests/${id}/propose-change`, { method: 'POST', body }),

  /** The employee's answer to a suggested change. */
  respondToProposal: (id: string, accepted: boolean): Promise<ApiLeaveRequest> =>
    apiRequest(`/leave/requests/${id}/proposal/respond`, {
      method: 'POST',
      body: { accepted },
    }),

  /** Calls off approved leave. A reason is required; the employee is told it. */
  proposeCancellation: (id: string, reason: string): Promise<ApiLeaveRequest> =>
    apiRequest(`/leave/requests/${id}/propose-cancel`, { method: 'POST', body: { reason } }),
};

/**
 * Teams: who covers for whom, and therefore whose leave can clash. Reading needs the
 * capability to read everybody's leave; changing needs `team:manage`.
 */
export const teamsApi = {
  list: (): Promise<Team[]> => apiRequest('/teams'),

  create: (body: { name: string; description?: string | null }): Promise<Team> =>
    apiRequest('/teams', { method: 'POST', body }),

  update: (
    id: string,
    body: { name?: string; description?: string | null; isActive?: boolean },
  ): Promise<Team> => apiRequest(`/teams/${id}`, { method: 'PATCH', body }),

  /** Puts an employee in this team, moving them out of any other. */
  assign: (id: string, userId: string): Promise<Team> =>
    apiRequest(`/teams/${id}/members/${userId}`, { method: 'PUT' }),

  remove: (id: string, userId: string): Promise<Team> =>
    apiRequest(`/teams/${id}/members/${userId}`, { method: 'DELETE' }),
};

/**
 * Leave scores: how a month's leave was asked for, out of 100.
 *
 * The same two calls as the attendance scores, for the same reason: your own is yours to
 * read, and everybody's belongs to whoever may read everybody's leave.
 */
export const leaveScoresApi = {
  one: (employee?: string, month?: string): Promise<LeaveScore> =>
    apiRequest('/leave/score', {
      query: { ...(employee ? { employee } : {}), ...(month ? { month } : {}) },
    }),

  everyone: (month?: string): Promise<LeaveScore[]> =>
    apiRequest('/leave/scores', { query: month ? { month } : {} }),
};

export interface ScoreAdjustmentQuery {
  month?: string;
  scoreType?: ScoreType;
  userId?: string;
}

export interface CreateScoreAdjustmentBody {
  userId: string;
  scoreType: ScoreType;
  month: string;
  criterion: ScoreCriterion;
  adjustedDeduction: number;
  /** The count the score should report; absent leaves the calculated count. */
  adjustedCount?: number;
  reason: string;
}

/**
 * Administrators' overrides of individual score deductions. Every route is administrators
 * only on the server; the screens only offer them to whoever holds `score:adjust`.
 */
export const scoreAdjustmentsApi = {
  list: (query: ScoreAdjustmentQuery): Promise<PaginatedResponse<ScoreAdjustment>> =>
    apiRequest('/score-adjustments', { query: { ...query, pageSize: 100 } }),

  create: (body: CreateScoreAdjustmentBody): Promise<ScoreAdjustmentResult> =>
    apiRequest('/score-adjustments', { method: 'POST', body }),

  update: (
    id: string,
    /** `adjustedCount: null` returns the count to the calculation. */
    body: { adjustedDeduction?: number; adjustedCount?: number | null; reason: string },
  ): Promise<ScoreAdjustmentResult> =>
    apiRequest(`/score-adjustments/${id}`, { method: 'PATCH', body }),

  /** Resets the criterion to its calculated deduction. */
  remove: (id: string): Promise<ScoreAdjustmentResult> =>
    apiRequest(`/score-adjustments/${id}`, { method: 'DELETE' }),
};

export interface EmployeeFilters {
  page?: number;
  pageSize?: number;
  search?: string;
  departmentId?: string;
  designationId?: string;
  /**
   * Show offboarded employees instead of current ones.
   *
   * Part of the filter rather than a separate call, so it takes part in the query key and
   * the two lists cannot share a cache entry -- which would be how a removed person turns
   * up in the directory after a refetch.
   */
  deleted?: boolean;
}

/**
 * The employment facts only HR and administrators may change.
 *
 * Note the joining date is here rather than in {@link EmployeeProfileBody}: earned leave is
 * counted from it, so it decides an entitlement and is not the employee's to edit.
 */
export interface EmployeeEmploymentBody {
  employeeId?: string;
  employeeTypeId?: string;
  employmentDurationMonths?: number;
  /**
   * The day a probation ended, for somebody who served one before this system existed.
   *
   * Nullable, unlike the joining date: an empty field is a statement that there was no
   * qualifying period, which puts annual leave back on the joining date and is the only way
   * to retract a date entered by mistake.
   */
  employmentPeriodEndDate?: string | null;
  departmentId?: string | null;
  designationId?: string | null;
  joinedOn?: string;
}

/** The profile fields a person may change about themselves. */
export interface EmployeeProfileBody {
  firstName: string;
  lastName: string;
  phone?: string;
  joinedOn?: string;
}

export const employeesApi = {
  list: (filters: EmployeeFilters = {}): Promise<PaginatedResponse<AuthenticatedUser>> =>
    apiRequest('/users', {
      query: {
        page: filters.page ?? 1,
        pageSize: filters.pageSize ?? 20,
        search: filters.search,
        departmentId: filters.departmentId,
        designationId: filters.designationId,
        // Omitted entirely unless asked for: the API treats any other value as the
        // ordinary directory, and sending `false` would put a meaningless pair in the URL.
        deleted: filters.deleted ? 'true' : undefined,
      },
    }),

  get: (id: string): Promise<AuthenticatedUser> => apiRequest(`/users/${id}`),

  /**
   * Onboards an employee directly, without waiting for them to sign up.
   *
   * Creates an active account with no password: the person signs in with Google and their
   * identity attaches on that first sign-in, matched on the address.
   */
  create: (body: CreateEmployeeInput): Promise<AuthenticatedUser> =>
    apiRequest('/users', { method: 'POST', body }),

  /** Google signups waiting on a decision. Admin and HR only. */
  signups: (): Promise<PendingSignup[]> => apiRequest('/users/signups'),

  /**
   * Admits a signup. This is where the account is configured -- until now it has no role,
   * no department, and no employee code.
   */
  approveSignup: (id: string, body: ApproveSignupInput): Promise<AuthenticatedUser> =>
    apiRequest(`/users/signups/${id}/approve`, { method: 'POST', body }),

  /** Rejects a signup, which deletes it outright. */
  rejectSignup: (id: string): Promise<void> =>
    apiRequest(`/users/signups/${id}`, { method: 'DELETE' }),

  updateMe: (body: Partial<EmployeeProfileBody>): Promise<AuthenticatedUser> =>
    apiRequest('/users/me', { method: 'PATCH', body }),

  /**
   * Changes the employment facts HR owns, on somebody else's record.
   *
   * Separate from {@link updateMe} because these four are not part of a personal profile:
   * they describe the employment rather than the person, and the API refuses all of them on
   * the self-service route. Department and job title accept null so they can be cleared;
   * the employee ID and joining date cannot be blanked once set.
   */
  update: (id: string, body: EmployeeEmploymentBody): Promise<AuthenticatedUser> =>
    apiRequest(`/users/${id}`, { method: 'PATCH', body }),

  /**
   * Changes somebody's access level.
   *
   * The server decides whether the caller may: an administrator may set any level, HR may
   * move somebody between Employee and HR but cannot grant Admin or alter an account that
   * already holds it. The UI narrows the options to match, but the refusal is the server's.
   */
  updateRole: (id: string, role: Role): Promise<AuthenticatedUser> =>
    apiRequest(`/users/${id}/role`, { method: 'PATCH', body: { role } }),

  /** What one person may do: their role's defaults, their overrides, and the result. */
  permissions: (id: string): Promise<UserPermissions> => apiRequest(`/users/${id}/permissions`),

  /**
   * Grants, revokes, or resets capabilities on one account, all at once.
   *
   * A change with `granted: null` forgets the override and lets the role's default apply
   * again, which is how a switch is put back rather than set to whatever the default is.
   */
  setPermissions: (id: string, changes: PermissionChange[]): Promise<UserPermissions> =>
    apiRequest(`/users/${id}/permissions`, { method: 'PUT', body: { changes } }),

  /**
   * Who this person reports to, and with it who decides their leave.
   *
   * Null returns them to HR. Their own id makes them their own manager, which is how somebody
   * nobody sits above is recorded -- their leave then becomes theirs to approve.
   */
  /**
   * Every active person, for a picker that has to offer the whole organisation.
   *
   * Not the paged list with a large page: that is refused above the page-size cap, and a
   * picker whose request 400s renders no options at all rather than saying so.
   */
  directory: (): Promise<PersonSummary[]> => apiRequest('/users/directory'),

  /** The people who report to the signed-in person, for a manager's pickers. */
  reports: (): Promise<PersonSummary[]> => apiRequest('/users/reports'),

  setManager: (id: string, managerUserId: string | null): Promise<AuthenticatedUser> =>
    apiRequest(`/users/${id}/manager`, { method: 'PATCH', body: { managerUserId } }),

  /**
   * Disables an account, or switches it back on.
   *
   * Not the same as removal. A disabled account is still an employee -- still in the
   * directory, still holding every record -- who cannot sign in at the moment. The server
   * requires the caller to outrank the target, so HR can disable an employee but not
   * another HR account.
   */
  updateStatus: (id: string, status: UserStatus): Promise<AuthenticatedUser> =>
    apiRequest(`/users/${id}/status`, { method: 'PATCH', body: { status } }),

  /**
   * Offboards an employee. A soft delete: history survives and this is reversible.
   *
   * Returns the removed record rather than nothing, so the screen that asked can say who
   * it was without having refetched a row that no longer appears in any list.
   */
  remove: (id: string): Promise<AuthenticatedUser> =>
    apiRequest(`/users/${id}`, { method: 'DELETE' }),

  /** Brings back an offboarded employee, employee code and history intact. */
  restore: (id: string): Promise<AuthenticatedUser> =>
    apiRequest(`/users/${id}/restore`, { method: 'POST' }),

  /**
   * Deletes a removed employee for good. Cannot be undone; the server refuses anybody not
   * removed first, and a name that does not match.
   */
  purge: (id: string, confirmName: string): Promise<PurgeEmployeeResult> =>
    apiRequest(`/users/${id}/purge`, { method: 'POST', body: { confirmName } }),
};

/**
 * File exports.
 *
 * Grouped rather than hung off each feature's object because they behave differently from
 * every other call here: nothing is returned to render, the browser saves a file instead.
 */
/**
 * Today across the workforce: the four figures, the roster behind them, and the exceptions.
 *
 * One call rather than three, because the figures and the roster have to agree -- "12
 * present" over a list of eleven is the failure this shape rules out.
 */
/**
 * Attendance scores: one figure out of 100 per person per month.
 *
 * Two calls rather than one filtered by id, because they are two different permissions: your
 * own score is yours to read, and everybody's belongs to whoever may read everybody's
 * attendance.
 */
export const scoresApi = {
  /** Omit the employee for your own, which needs no extra capability. */
  one: (employee?: string, month?: string): Promise<AttendanceScore> =>
    apiRequest('/attendance/score', {
      query: { ...(employee ? { employee } : {}), ...(month ? { month } : {}) },
    }),

  everyone: (month?: string): Promise<AttendanceScore[]> =>
    apiRequest('/attendance/scores', { query: month ? { month } : {} }),
};

/**
 * A manager's mark on a report's day: an unauthorised absence, in their judgement.
 *
 * A day with no clock-in costs nothing on its own; this is what makes it count. The
 * employee's named manager only, which the server enforces.
 */
export const absencesApi = {
  mark: (userId: string, date: string, note?: string): Promise<AttendanceDay> =>
    apiRequest(`/attendance/users/${userId}/absences/${date}`, {
      method: 'PUT',
      body: { ...(note ? { note } : {}) },
    }),

  unmark: (userId: string, date: string): Promise<AttendanceDay> =>
    apiRequest(`/attendance/users/${userId}/absences/${date}`, { method: 'DELETE' }),
};

export const todayApi = {
  overview: (): Promise<TodayOverview> => apiRequest('/attendance/today'),
};

export const exportsApi = {
  /**
   * Leave history as CSV.
   *
   * `userId` narrows it to one employee, and a screen showing one person's history must pass
   * it: the endpoint widens to the whole organisation for a caller who can read others, so an
   * unscoped export from a personal page would hand HR a file that did not match what they
   * were looking at.
   */
  /**
   * Leave history as CSV, under whatever narrows the screen it was asked from.
   *
   * Every filter, including the chosen card and the window of filing dates one day's
   * section covers -- an export that quietly ignored either would hand somebody a file
   * that did not match what they were looking at when they pressed the button.
   */
  leaveRequests: (options: LeaveHistoryFilters = {}): Promise<void> =>
    downloadFile('/leave/requests/export', {
      userId: options.userId,
      search: options.search,
      status: options.status,
      outcome: options.outcome,
      leaveTypeId: options.leaveTypeId,
      from: options.from,
      to: options.to,
      filedFrom: options.filedFrom,
      filedTo: options.filedTo,
      others: options.others ? 'true' : undefined,
    }),

  attendance: (from: string, to: string, userId?: string): Promise<void> =>
    downloadFile('/attendance/export', { from, to, userId }),

  /**
   * The day-by-day summary sheet: a row per person per day, then the totals.
   *
   * Omitting `userId` asks for the whole workforce, which the server allows only with the
   * capability to read anybody's attendance and otherwise narrows to the caller.
   */
  attendanceSummary: (from: string, to: string, userId?: string): Promise<void> =>
    downloadFile('/attendance/summary-export', { from, to, userId }),

  calendar: (from: string, to: string): Promise<void> =>
    downloadFile('/calendar/export', { from, to }),
};

export interface LeaveTypeBody {
  code: string;
  name: string;
  /**
   * How a request of this type reaches a decision, and the notice bands it is measured
   * against. See the contract on `LeaveType` for what each value does.
   */
  autoApproval?: LeaveAutoApproval;
  policyTiers?: LeavePolicyTier[];
  requiresHandover?: boolean;
  /** Days per calendar month one employee may request, or null for no cap. */
  monthlyLimitDays?: number | null;
  /** Position in the half-day payment order, or null when the type allows no half days. */
  halfDayFundingOrder?: number | null;
  /**
   * The flat allocation, for a granted type.
   *
   * Optional because an earned type has no flat allocation to state: the number that matters
   * there is {@link accrualWorkingDays}, and sending a days figure alongside it would imply
   * the two combine, which they do not.
   */
  defaultDays?: number;
  /**
   * The allocation for an employee still serving a qualifying period.
   *
   * Null rather than omitted turns it off: omitting leaves whatever was configured before in
   * place, so a type switched back to one figure for everybody would carry on giving
   * probationers a different one, invisibly.
   */
  probationDefaultDays?: number | null;
  color?: string;
  isPaid?: boolean;
  displayOrder?: number;
  /**
   * Office working days that earn one day of this type.
   *
   * Null turns earning off and returns the type to a flat allocation, which is why it is
   * nullable rather than merely optional: omitting the field changes nothing, sending null
   * clears it.
   */
  accrualWorkingDays?: number | null;
}

export interface AttendancePolicyBody {
  workStartTime: string;
  workEndTime: string;
  onTimeUntil: string;
  bufferUntil: string;
  workingDays: number[];
  breaks: PolicyBreakInput[];
  effectiveFrom: string;
}

export const configurationApi = {
  departments: (includeInactive = false): Promise<NamedOption[]> =>
    apiRequest('/configuration/departments', { query: { includeInactive } }),
  /** The kinds of employment somebody can be put on. Read-only: the set is seeded. */
  employeeTypes: (includeInactive = false): Promise<EmployeeType[]> =>
    apiRequest('/configuration/employee-types', { query: { includeInactive } }),

  designations: (includeInactive = false): Promise<NamedOption[]> =>
    apiRequest('/configuration/designations', { query: { includeInactive } }),

  /**
   * `includeInactive` exists for the settings screen only.
   *
   * Everywhere else wants active types, because an application form offering a retired
   * category would let somebody file against it. Settings wants all of them, since
   * reinstating one is impossible if it cannot be seen.
   */
  leaveTypes: (includeInactive = false): Promise<LeaveType[]> =>
    apiRequest('/configuration/leave-types', { query: { includeInactive } }),

  createLeaveType: (body: LeaveTypeBody): Promise<LeaveType> =>
    apiRequest('/configuration/leave-types', { method: 'POST', body }),

  /** No delete: retiring a type is `isActive: false`, so filed requests keep their label. */
  updateLeaveType: (
    id: string,
    body: Partial<Omit<LeaveTypeBody, 'code'>> & {
      isActive?: boolean;
    },
  ): Promise<LeaveType> =>
    apiRequest(`/configuration/leave-types/${id}`, { method: 'PATCH', body }),

  holidays: (year?: number, includeInactive = false): Promise<Holiday[]> =>
    apiRequest('/configuration/holidays', { query: { year, includeInactive } }),

  updateHoliday: (
    id: string,
    body: { name?: string; holidayDate?: string; isActive?: boolean },
  ): Promise<Holiday> => apiRequest(`/configuration/holidays/${id}`, { method: 'PATCH', body }),

  createDepartment: (name: string): Promise<NamedOption> =>
    apiRequest('/configuration/departments', { method: 'POST', body: { name } }),

  updateDepartment: (
    id: string,
    body: { name?: string; isActive?: boolean },
  ): Promise<NamedOption> =>
    apiRequest(`/configuration/departments/${id}`, { method: 'PATCH', body }),

  createDesignation: (name: string): Promise<NamedOption> =>
    apiRequest('/configuration/designations', { method: 'POST', body: { name } }),

  updateDesignation: (
    id: string,
    body: { name?: string; isActive?: boolean },
  ): Promise<NamedOption> =>
    apiRequest(`/configuration/designations/${id}`, { method: 'PATCH', body }),

  /** Null when nothing has been configured, which the seed makes unlikely. */
  attendancePolicy: (): Promise<AttendancePolicy | null> =>
    apiRequest('/configuration/attendance-policy'),

  /** POST, not PATCH: this writes a new version rather than editing the current one. */
  updateAttendancePolicy: (body: AttendancePolicyBody): Promise<AttendancePolicy> =>
    apiRequest('/configuration/attendance-policy', { method: 'POST', body }),

  organization: (): Promise<OrganizationSettings> => apiRequest('/configuration/organization'),

  updateOrganization: (body: Partial<OrganizationSettings>): Promise<OrganizationSettings> =>
    apiRequest('/configuration/organization', { method: 'PATCH', body }),

  /**
   * When the shift reminders go out.
   *
   * Readable by everyone, not only by HR: the profile screen explains what connecting
   * Telegram will actually send, and it cannot say that without knowing whether reminders
   * are switched on at all.
   */
  reminders: (): Promise<ReminderSettings> => apiRequest('/configuration/reminders'),

  updateReminders: (body: ReminderSettingsBody): Promise<ReminderSettings> =>
    apiRequest('/configuration/reminders', { method: 'PATCH', body }),

  /**
   * Saves the Telegram bot token, or removes it with an empty string.
   *
   * Administrators only -- the server refuses it for anybody else. There is no matching read:
   * the token is a credential and no endpoint returns it, so the response says whether one is
   * configured and which bot it belongs to.
   */
  setTelegramToken: (token: string): Promise<ReminderSettings> =>
    apiRequest('/configuration/telegram-token', { method: 'PATCH', body: { token } }),

  /**
   * Starts connecting the group that clock-ins are posted to. Administrators only.
   *
   * Returns both ways of using the link, because there are two situations: the URL adds the
   * bot to a group and binds it in one step, and the command is what to paste if the bot is
   * already a member of the group.
   */
  telegramGroupLink: (): Promise<TelegramGroupLink> =>
    apiRequest('/configuration/telegram-group', { method: 'POST' }),

  disconnectTelegramGroup: (): Promise<ReminderSettings> =>
    apiRequest('/configuration/telegram-group', { method: 'DELETE' }),

  /**
   * Starts connecting the group the daily leave summary is posted to. Administrators only.
   *
   * A different chat from the clock-in group, and the server refuses the same one for both:
   * a summary posted into a room filling up with arrivals would be missed by the people who
   * needed it. One bot serves both, so there is no second token.
   */
  leaveGroupLink: (): Promise<TelegramGroupLink> =>
    apiRequest('/configuration/telegram-leave-group', { method: 'POST' }),

  disconnectLeaveGroup: (): Promise<ReminderSettings> =>
    apiRequest('/configuration/telegram-leave-group', { method: 'DELETE' }),

  /**
   * The third feed: announcements, company events and work anniversaries. Connected the
   * same way as the other two, or by typing its chat id -- which the server checks with
   * Telegram before saving, so the bot must already be in the group.
   */
  announcementGroupLink: (): Promise<TelegramGroupLink> =>
    apiRequest('/configuration/telegram-announcement-group', { method: 'POST' }),

  connectAnnouncementGroup: (chatId: string): Promise<ReminderSettings> =>
    apiRequest('/configuration/telegram-announcement-group', {
      method: 'PUT',
      body: { chatId },
    }),

  disconnectAnnouncementGroup: (): Promise<ReminderSettings> =>
    apiRequest('/configuration/telegram-announcement-group', { method: 'DELETE' }),

  /** Posts a test message there. Rejects with Telegram's reason when it is refused. */
  testAnnouncementGroup: (): Promise<void> =>
    apiRequest('/configuration/telegram-announcement-group/test', { method: 'POST' }),

  /**
   * The team group every employee is invited into. Not a feed -- nothing is posted there --
   * so it may be any chat. Connected the same two ways as the announcement group.
   */
  teamGroupLink: (): Promise<TelegramGroupLink> =>
    apiRequest('/configuration/telegram-team-group', { method: 'POST' }),

  connectTeamGroup: (chatId: string): Promise<ReminderSettings> =>
    apiRequest('/configuration/telegram-team-group', { method: 'PUT', body: { chatId } }),

  disconnectTeamGroup: (): Promise<ReminderSettings> =>
    apiRequest('/configuration/telegram-team-group', { method: 'DELETE' }),

  /** The welcome messages for a new joiner. Null for either restores its default. */
  setWelcomeMessages: (
    groupTemplate: string | null,
    directTemplate: string | null,
  ): Promise<ReminderSettings> =>
    apiRequest('/configuration/telegram-team-group/welcome-messages', {
      method: 'PUT',
      body: { groupTemplate, directTemplate },
    }),

  /** Whether the bot can actually invite people there, asked of Telegram each time. */
  teamGroupHealth: (): Promise<TeamGroupHealth> =>
    apiRequest('/configuration/telegram-team-group/health'),

  /** Invites every connected employee who is not in the group yet. */
  inviteEveryoneToTeamGroup: (): Promise<TeamGroupBulkInviteResult> =>
    apiRequest('/configuration/telegram-team-group/invite-pending', { method: 'POST' }),
};

/** The three reminder settings HR may change. `telegramConfigured` is the server's to say. */
export interface ReminderSettingsBody {
  enabled?: boolean;
  clockInReminderMinutes?: number;
  clockOutReminderMinutes?: number;
}

export const telegramApi = {
  /**
   * Whether this person's Telegram is connected yet.
   *
   * Polled while they are in Telegram pressing Start. Small on purpose: the alternative is
   * re-reading the whole session, which resolves relations and a shift policy to answer the
   * same yes-or-no question.
   */
  status: (): Promise<TelegramLinkStatus> => apiRequest('/integrations/telegram/link'),

  /**
   * Starts connecting the signed-in person's own Telegram account.
   *
   * There is no administrative equivalent, and there cannot be: a chat id is only ever
   * learned from somebody messaging the bot themselves. That is Telegram's design rather
   * than a rule here, and it happens to be the right consent model -- reminders arrive on a
   * personal phone, and connecting is the only way to ask for them.
   */
  link: (): Promise<TelegramConnectLink> =>
    apiRequest('/integrations/telegram/link', { method: 'POST' }),

  unlink: (): Promise<void> => apiRequest('/integrations/telegram/link', { method: 'DELETE' }),

  /** Where the signed-in person stands with the team group, with their link while it is live. */
  myTeamGroup: (): Promise<TeamGroupStatus> => apiRequest('/integrations/telegram/team-group/me'),

  /** Has the bot send the signed-in person a link into the team group. */
  sendMyTeamGroupLink: (): Promise<TeamGroupStatus> =>
    apiRequest('/integrations/telegram/team-group/me/link', { method: 'POST' }),

  /** Where an employee stands with the team group. Never their link: it is theirs to use. */
  teamGroupFor: (userId: string): Promise<TeamGroupStatus> =>
    apiRequest(`/integrations/telegram/team-group/${userId}`),

  /** Has the bot send an employee a link into the team group. */
  inviteToTeamGroup: (userId: string): Promise<TeamGroupStatus> =>
    apiRequest(`/integrations/telegram/team-group/${userId}/invite`, {
      method: 'POST',
    }),
};

/**
 * A new joiner's checklist. HR sets it up and keeps it current; the employee reads their own.
 * Saving sends the whole checklist, so what is stored is exactly what was on screen.
 */
export const onboardingApi = {
  mine: (): Promise<OnboardingResponse> => apiRequest('/onboarding/me'),

  inProgress: (): Promise<OnboardingSummary[]> => apiRequest('/onboarding'),

  forUser: (userId: string): Promise<OnboardingResponse> => apiRequest(`/onboarding/${userId}`),

  save: (userId: string, body: SaveOnboardingInput): Promise<Onboarding> =>
    apiRequest(`/onboarding/${userId}`, { method: 'PUT', body }),

  complete: (userId: string): Promise<Onboarding> =>
    apiRequest(`/onboarding/${userId}/complete`, { method: 'POST' }),

  reopen: (userId: string): Promise<Onboarding> =>
    apiRequest(`/onboarding/${userId}/reopen`, { method: 'POST' }),
};

export const dashboardApi = {
  me: (): Promise<EmployeeDashboard> => apiRequest('/dashboard/me'),
  team: (): Promise<TeamDashboard> => apiRequest('/dashboard/team'),
};

export interface CompanyEventBody {
  title: string;
  description?: string;
  startDate: string;
  endDate?: string;
  startTime?: string;
  endTime?: string;
  location?: string;
  visibilityScope?: 'ALL' | 'DEPARTMENT';
  departmentId?: string;
}

export const calendarApi = {
  /** Everything on the calendar in a date range: leave, holidays, events, anniversaries. */
  entries: (from: string, to: string): Promise<CalendarEntry[]> =>
    apiRequest('/calendar', { query: { from, to } }),

  upcoming: (limit = 3): Promise<CalendarEntry[]> =>
    apiRequest('/calendar/upcoming', { query: { limit } }),

  /**
   * Company events a page at a time, filtered by lifecycle on the server. The dashboard asks
   * for current and upcoming; the history page for any of the three.
   */
  events: (
    page = 1,
    pageSize = 10,
    lifecycle?: readonly LifecycleStatus[],
  ): Promise<PaginatedResponse<CompanyEvent>> =>
    apiRequest('/calendar/events', {
      query: { page, pageSize, lifecycle: lifecycle?.length ? lifecycle.join(',') : undefined },
    }),

  createEvent: (body: CompanyEventBody): Promise<CompanyEvent> =>
    apiRequest('/calendar/events', { method: 'POST', body }),

  updateEvent: (id: string, body: Partial<CompanyEventBody>): Promise<CompanyEvent> =>
    apiRequest(`/calendar/events/${id}`, { method: 'PATCH', body }),

  cancelEvent: (id: string): Promise<void> =>
    apiRequest(`/calendar/events/${id}`, { method: 'DELETE' }),
};

export interface AnnouncementBody {
  title: string;
  body: string;
  category?: 'GENERAL' | 'POLICY' | 'EVENT' | 'URGENT';
  audienceScope?: 'ALL' | 'DEPARTMENT';
  departmentId?: string;
  /** A future instant schedules the release. */
  publishAt?: string;
  /** Release immediately. Ignored when `publishAt` is given. */
  publishNow?: boolean;
  /** First day it is about, `YYYY-MM-DD`. Omitted means the release day; null resets it. */
  effectiveFrom?: string | null;
  /** Last day it is about. Omitted means a single day; null resets it. */
  effectiveUntil?: string | null;
}

export const announcementsApi = {
  list: (
    page = 1,
    pageSize = 6,
    lifecycle?: readonly LifecycleStatus[],
  ): Promise<PaginatedResponse<Announcement>> =>
    apiRequest('/announcements', {
      query: { page, pageSize, lifecycle: lifecycle?.length ? lifecycle.join(',') : undefined },
    }),

  /** Released announcements that are current or upcoming. Past ones never come back here. */
  feed: (limit = 3): Promise<Announcement[]> =>
    apiRequest('/announcements/feed', { query: { limit } }),

  create: (body: AnnouncementBody): Promise<Announcement> =>
    apiRequest('/announcements', { method: 'POST', body }),

  update: (id: string, body: Partial<AnnouncementBody>): Promise<Announcement> =>
    apiRequest(`/announcements/${id}`, { method: 'PATCH', body }),

  /** Withdraws it. The row is archived, not deleted. */
  archive: (id: string): Promise<void> => apiRequest(`/announcements/${id}`, { method: 'DELETE' }),
};

/** Composing or editing a poll. Editing is refused once anybody has voted. */
export interface PollBody {
  question: string;
  description?: string;
  /** Two to ten answers, in the order they should be shown. */
  options?: string[];
  /** An instant to stop voting, or null for a poll closed by hand. */
  closesAt?: string | null;
}

export const pollsApi = {
  list: (page = 1, pageSize = 10): Promise<PaginatedResponse<Poll>> =>
    apiRequest('/polls', { query: { page, pageSize } }),

  create: (body: PollBody): Promise<Poll> => apiRequest('/polls', { method: 'POST', body }),

  update: (id: string, body: Partial<PollBody>): Promise<Poll> =>
    apiRequest(`/polls/${id}`, { method: 'PATCH', body }),

  /** Stops the voting now, whatever deadline the poll was given. */
  close: (id: string): Promise<Poll> => apiRequest(`/polls/${id}/close`, { method: 'POST' }),

  /** Withdraws it. The poll is archived, not deleted: people answered it. */
  archive: (id: string): Promise<void> => apiRequest(`/polls/${id}`, { method: 'DELETE' }),

  /** Casts a vote, or moves the one already cast. One per person, either way. */
  vote: (id: string, optionId: string): Promise<Poll> =>
    apiRequest(`/polls/${id}/vote`, { method: 'POST', body: { optionId } }),
};

/** Declaring a public holiday, which is what the calendar's "Public Holiday" type does. */
export const holidaysApi = {
  create: (name: string, holidayDate: string, description?: string): Promise<Holiday> =>
    apiRequest('/configuration/holidays', {
      method: 'POST',
      body: { name, holidayDate, description },
    }),
};

export const apiKeysApi = {
  /** Every key, live ones first. Never carries a secret. */
  list: (): Promise<ApiKey[]> => apiRequest('/api-keys'),

  /**
   * Mints a key. The response is the only time the secret is readable, so the caller shows
   * it once and forgets it; the server keeps only its hash.
   */
  create: (input: CreateApiKeyInput): Promise<CreatedApiKey> =>
    apiRequest('/api-keys', { method: 'POST', body: input }),

  revoke: (id: string): Promise<ApiKey> => apiRequest(`/api-keys/${id}`, { method: 'DELETE' }),
};

export interface NotificationFilters {
  category?: NotificationCategory;
  limit?: number;
}

export const notificationsApi = {
  list: (filters: NotificationFilters = {}): Promise<Notification[]> =>
    apiRequest('/notifications', {
      query: { category: filters.category, limit: filters.limit ?? 30 },
    }),

  counts: (): Promise<NotificationCounts> => apiRequest('/notifications/counts'),

  /** Opening the bell. Clears the badge, not the per-item highlight. */
  markSeen: (): Promise<void> => apiRequest('/notifications/seen', { method: 'POST' }),

  /** One item, or a whole section when visiting its page. */
  markRead: (body: { ids?: string[]; category?: NotificationCategory }): Promise<void> =>
    apiRequest('/notifications/read', { method: 'POST', body }),
};
