import {
  type UseMutationResult,
  type UseQueryResult,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';

import type {
  ApiKey,
  ApproveSignupInput,
  AuthenticatedUser,
  CompanyEvent,
  LifecycleStatus,
  PaginatedResponse,
  Poll,
  ScoreAdjustment,
  CreateApiKeyInput,
  CreatedApiKey,
  CreateEmployeeInput,
  EmployeeDashboard,
  Notification,
  NotificationCategory,
  NotificationCounts,
  Onboarding,
  OrganizationSettings,
  PermissionChange,
  AttendanceScore,
  LeaveRequest,
  LeaveConflictGroup,
  LeavePreview,
  LeavePreviewQuery,
  LeaveScore,
  LeaveUsageSummary,
  PersonSummary,
  ResolveTeamConflictBody,
  Team,
  Role,
  SaveOnboardingInput,
  TeamDashboard,
  TeamGroupStatus,
  TodayOverview,
  UserStatus,
} from '@repo/types';

import { toAnnouncement, toCalendarEvent, toUpcomingEvent } from './adapters';
import {
  absencesApi,
  announcementsApi,
  apiKeysApi,
  attendanceApi,
  calendarApi,
  configurationApi,
  onboardingApi,
  telegramApi,
  type LeaveHistoryFilters,
  type ReminderSettingsBody,
  dashboardApi,
  employeesApi,
  holidaysApi,
  leaveApi,
  leaveScoresApi,
  notificationsApi,
  pollsApi,
  scoreAdjustmentsApi,
  scoresApi,
  teamsApi,
  todayApi,
  type CreateScoreAdjustmentBody,
  type ScoreAdjustmentQuery,
  type AnnouncementBody,
  type PollBody,
  type AttendancePolicyBody,
  type CompanyEventBody,
  type CreateLeaveRequestBody,
  type EmployeeEmploymentBody,
  type EmployeeFilters,
  type LeaveTypeBody,
  type UpdateLeaveRequestBody,
} from './api';
import type { Announcement, CalendarEvent, UpcomingEvent } from './types';

/**
 * Every server-state hook the screens use.
 *
 * Query keys are arrays whose first element names the resource, so a mutation can
 * invalidate a whole area -- `['dashboard']` after clocking in -- without listing each
 * dependent query. Clocking in changes the workforce board and the team metrics as well
 * as your own card, and invalidating by prefix is what keeps them from disagreeing.
 */

export const queryKeys = {
  dashboard: ['dashboard'] as const,
  attendance: ['attendance'] as const,
  leave: ['leave'] as const,
  employees: ['employees'] as const,
  configuration: ['configuration'] as const,
  calendar: ['calendar'] as const,
  announcements: ['announcements'] as const,
  polls: ['polls'] as const,
  notifications: ['notifications'] as const,
  apiKeys: ['api-keys'] as const,
  scoreAdjustments: ['score-adjustments'] as const,
  onboarding: ['onboarding'] as const,
  teamGroup: ['team-group'] as const,
  teams: ['teams'] as const,
};

export function useEmployeeDashboard(): UseQueryResult<EmployeeDashboard> {
  return useQuery({
    queryKey: [...queryKeys.dashboard, 'me'],
    queryFn: () => dashboardApi.me(),
  });
}

export function useTeamDashboard(enabled = true): UseQueryResult<TeamDashboard> {
  return useQuery({
    queryKey: [...queryKeys.dashboard, 'team'],
    queryFn: () => dashboardApi.team(),
    enabled,
  });
}

/**
 * Today across the workforce, for whoever may read everybody's attendance.
 *
 * Kept fresh on a short stale time rather than refetched on a timer: the page is read in
 * glances through the morning, and a figure that is thirty seconds old is fine while a poll
 * running behind an unattended tab all day is not.
 */
export function useTodayOverview(enabled = true): UseQueryResult<TodayOverview> {
  return useQuery({
    queryKey: [...queryKeys.attendance, 'today-overview'],
    queryFn: () => todayApi.overview(),
    staleTime: 30_000,
    enabled,
  });
}

/**
 * Your own attendance score for a month.
 *
 * Held for a few minutes: it moves when a day is recorded or corrected, neither of which
 * happens while somebody is reading their own card.
 */
export function useMyAttendanceScore(month?: string): UseQueryResult<AttendanceScore> {
  return useAttendanceScore(undefined, month);
}

/**
 * One person's score: your own with no employee, or a colleague's with one.
 *
 * The employee is part of the key, so opening a second person on the attendance screen cannot
 * show the first one's figure while the request is in flight.
 */
export function useAttendanceScore(
  employee?: string,
  month?: string,
  enabled = true,
): UseQueryResult<AttendanceScore> {
  return useQuery({
    queryKey: [...queryKeys.attendance, 'score', employee ?? 'me', month ?? 'current'],
    queryFn: () => scoresApi.one(employee, month),
    staleTime: 5 * 60_000,
    enabled,
  });
}

/** Everybody's, for whoever may read everybody's attendance. */
export function useAttendanceScores(
  month?: string,
  enabled = true,
): UseQueryResult<AttendanceScore[]> {
  return useQuery({
    queryKey: [...queryKeys.attendance, 'scores', month ?? 'current'],
    queryFn: () => scoresApi.everyone(month),
    staleTime: 5 * 60_000,
    enabled,
  });
}

/** The signed-in person's direct reports, for whoever manages anybody. */
export function useMyReports(enabled = true): UseQueryResult<PersonSummary[]> {
  return useQuery({
    queryKey: [...queryKeys.employees, 'reports'],
    queryFn: () => employeesApi.reports(),
    staleTime: 5 * 60_000,
    enabled,
  });
}

/**
 * Marks or withdraws an unauthorised absence on one of the manager's reports.
 *
 * Invalidates attendance wholesale: the day, the month's score and the dashboard card all
 * read the same mark, and a day marked here that left the card at its old figure would be
 * two screens disagreeing about one fact.
 */
export function useMarkAbsence() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ date, marked, note, userId }: MarkAbsenceInput) =>
      marked ? absencesApi.mark(userId, date, note) : absencesApi.unmark(userId, date),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.attendance });
      await queryClient.invalidateQueries({ queryKey: queryKeys.dashboard });
    },
  });
}

export interface MarkAbsenceInput {
  userId: string;
  date: string;
  /** True marks the day; false withdraws the mark. */
  marked: boolean;
  note?: string;
}

/**
 * Everybody who could be picked from a list of people.
 *
 * Cached hard: the set changes when somebody joins or leaves, which is not while a dropdown
 * is open, and three pickers ask for it.
 */
export function useDirectory(enabled = true): UseQueryResult<PersonSummary[]> {
  return useQuery({
    queryKey: [...queryKeys.employees, 'directory'],
    queryFn: () => employeesApi.directory(),
    staleTime: 5 * 60_000,
    enabled,
  });
}

export function useWorkforceStatus() {
  return useQuery({
    queryKey: [...queryKeys.attendance, 'workforce'],
    queryFn: () => attendanceApi.workforce(),
  });
}

export function useMyLeaveBalances() {
  return useQuery({
    queryKey: [...queryKeys.leave, 'balances', 'me'],
    queryFn: () => leaveApi.myBalances(),
  });
}

/**
 * The signed-in employee's own leave requests.
 *
 * The caller passes their own id, and it is part of the query key: without it two users in
 * one browser session -- a sign-out and a sign-in -- would read each other's cached list.
 */
export function useMyLeaveRequests(userId: string, page = 1, pageSize = 20) {
  return useQuery({
    queryKey: [...queryKeys.leave, 'requests', 'me', userId, page, pageSize],
    queryFn: () => leaveApi.myRequests(userId, page, pageSize),
  });
}

/**
 * The organisation's leave history, filtered. HR and administrators only.
 *
 * Every filter is part of the query key, so changing one is a different cached page rather
 * than a refetch that briefly shows the previous answer under the new heading.
 *
 * `placeholderData` keeps the last page on screen while the next one loads, which is what
 * stops the table collapsing to empty and the page jumping every time somebody pages or
 * narrows a filter.
 */
export function useLeaveHistory(filters: LeaveHistoryFilters) {
  return useQuery({
    queryKey: [...queryKeys.leave, 'requests', 'history', filters],
    queryFn: () => leaveApi.history(filters),
    placeholderData: (previous) => previous,
  });
}

/**
 * The counts on the cards above the history.
 *
 * Kept as a query of its own rather than derived from the page below it, because the page is
 * twenty rows of a result that may be hundreds: a card has to count the whole thing or it is
 * saying something untrue.
 */
export function useLeaveSummary(filters: LeaveHistoryFilters, enabled = true) {
  return useQuery({
    queryKey: [...queryKeys.leave, 'requests', 'summary', filters],
    queryFn: () => leaveApi.summary(filters),
    placeholderData: (previous) => previous,
    enabled,
  });
}

/**
 * One request by id, for a page opened on it -- from a notification, say -- so the dialog
 * can show it without waiting for it to turn up in a list it may not be on the first page of.
 */
export function useLeaveRequestById(id: string | null) {
  return useQuery({
    queryKey: [...queryKeys.leave, 'requests', 'one', id],
    queryFn: () => leaveApi.request(id ?? ''),
    enabled: id !== null,
  });
}

/**
 * Records leave taken before this system existed. Administrators only.
 *
 * Invalidates leave and the dashboards, because the figure moves what everybody's balance
 * cards say -- including the employee's own, which is the point of recording it.
 */
export function useSetOpeningUsed() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (body: { userId: string; leaveTypeId: string; days: number }) =>
      leaveApi.setOpeningUsed(body),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.leave });
      await queryClient.invalidateQueries({ queryKey: queryKeys.dashboard });
    },
  });
}

/**
 * Sets an employee's leave allowance by hand. Administrators only.
 *
 * Invalidates leave and the dashboards: the allowance moves what every balance card says,
 * the employee's own included, which is the point of setting it.
 */
export function useSetLeaveAllocation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (body: { userId: string; leaveTypeId: string; days: number | null }) =>
      leaveApi.setAllocation(body),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.leave });
      await queryClient.invalidateQueries({ queryKey: queryKeys.dashboard });
    },
  });
}

export function usePendingLeaveRequests(enabled = true) {
  return useQuery({
    queryKey: [...queryKeys.leave, 'requests', 'pending'],
    queryFn: () => leaveApi.pending(),
    enabled,
  });
}

export function useEmployees(filters: EmployeeFilters, enabled = true) {
  return useQuery({
    queryKey: [...queryKeys.employees, filters],
    queryFn: () => employeesApi.list(filters),
    enabled,
  });
}

/**
 * Leave types.
 *
 * `includeInactive` is part of the query key rather than a filter applied to one cached list:
 * the two answers come from different requests, and sharing a key would let a settings screen
 * showing retired types poison the application form that must not offer them.
 */
/**
 * One employee's record, for the employee details screen.
 *
 * Four separate queries rather than one aggregate endpoint, because each already exists and
 * each is guarded on its own: the profile, the balances, the attendance history, and the leave
 * history. A caller without `attendance:read:any` gets a 403 on the third and still sees the
 * rest, which is the correct partial answer rather than an all-or-nothing failure.
 */
export function useEmployee(userId: string, enabled = true) {
  return useQuery({
    queryKey: [...queryKeys.employees, 'detail', userId],
    queryFn: () => employeesApi.get(userId),
    enabled: enabled && userId.length > 0,
  });
}

export function useEmployeeBalances(userId: string, enabled = true) {
  return useQuery({
    queryKey: [...queryKeys.leave, 'balances', userId],
    queryFn: () => leaveApi.balancesFor(userId),
    enabled: enabled && userId.length > 0,
  });
}

/**
 * Sets an employee's clock-in on a day. Their history, the scores, the curve and the
 * dashboard all read that day, so all of them are refreshed.
 */
export function useAdjustClockIn() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ date, time, userId }: { userId: string; date: string; time: string }) =>
      attendanceApi.adjustClockIn(userId, date, time),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.attendance });
      await queryClient.invalidateQueries({ queryKey: queryKeys.dashboard });
    },
  });
}

export function useEmployeeAttendance(userId: string, from: string, to: string, enabled = true) {
  return useQuery({
    queryKey: [...queryKeys.attendance, 'history', userId, from, to],
    queryFn: () => attendanceApi.historyFor(userId, from, to),
    enabled: enabled && userId.length > 0,
    // A colleague's history needs `attendance:read:any`; without it this 403s once and stops
    // rather than retrying a refusal.
    retry: false,
  });
}

/**
 * The leave types the signed-in employee may apply for.
 *
 * Distinct from {@link useLeaveTypes}, which is the configuration list Settings edits. This
 * one is narrowed by the employee's own employment type, so the request form never offers a
 * choice the server would refuse.
 */
export function useAvailableLeaveTypes() {
  return useQuery({
    queryKey: [...queryKeys.leave, 'types', 'available'],
    queryFn: () => leaveApi.availableTypes(),
  });
}

export function useLeaveTypes(includeInactive = false) {
  return useQuery({
    queryKey: [...queryKeys.configuration, 'leave-types', includeInactive],
    queryFn: () => configurationApi.leaveTypes(includeInactive),
    // Reference data changes rarely and is read by several screens at once.
    staleTime: 5 * 60_000,
  });
}

export function useDepartments() {
  return useQuery({
    queryKey: [...queryKeys.configuration, 'departments'],
    queryFn: () => configurationApi.departments(),
    staleTime: 5 * 60_000,
  });
}

/**
 * The employee types, for the forms that have to choose one.
 *
 * Cached hard: the set is seeded and changes about never, and three dialogs ask for it.
 */
export function useEmployeeTypes() {
  return useQuery({
    queryKey: [...queryKeys.configuration, 'employee-types'],
    queryFn: () => configurationApi.employeeTypes(),
    staleTime: Number.POSITIVE_INFINITY,
  });
}

export function useDesignations() {
  return useQuery({
    queryKey: [...queryKeys.configuration, 'designations'],
    queryFn: () => configurationApi.designations(),
    staleTime: 5 * 60_000,
  });
}

/** Clocking in or out. Both refresh the dashboard, which carries the workforce board. */
export function useClockMutation(): UseMutationResult<unknown, Error, 'in' | 'out'> {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (direction: 'in' | 'out') =>
      direction === 'in' ? attendanceApi.clockIn() : attendanceApi.clockOut(),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.dashboard });
      await queryClient.invalidateQueries({ queryKey: queryKeys.attendance });
    },
  });
}

export function useCreateLeaveRequest() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (body: CreateLeaveRequestBody) => leaveApi.create(body),
    onSuccess: async () => {
      // A submitted request reserves days, so the balances change too.
      await queryClient.invalidateQueries({ queryKey: queryKeys.leave });
      await queryClient.invalidateQueries({ queryKey: queryKeys.dashboard });
    },
  });
}

export function useCancelLeaveRequest() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (id: string) => leaveApi.cancel(id),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.leave });
      await queryClient.invalidateQueries({ queryKey: queryKeys.dashboard });
    },
  });
}

export interface ReviewLeaveInput {
  id: string;
  decision: 'approve' | 'reject';
  comment?: string;
  /** True when the thing being decided is a cancellation rather than the leave itself. */
  cancellation?: boolean;
  /** Approve past the one-approved-per-team rule. Needs `overrideReason`. */
  overrideTeamCapacity?: boolean;
  overrideReason?: string;
}

/**
 * Records a decision on one queue item, whichever kind it is.
 *
 * `cancellation` picks the endpoint rather than the caller doing it, because the queue holds
 * both kinds and the buttons are the same two buttons -- and approving means opposite things
 * for each, which is exactly the mistake worth making impossible here.
 */
export function useReviewLeaveRequest() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({
      cancellation,
      comment,
      decision,
      id,
      overrideReason,
      overrideTeamCapacity,
    }: ReviewLeaveInput) => {
      if (cancellation) {
        return decision === 'approve'
          ? leaveApi.approveCancellation(id, comment)
          : leaveApi.rejectCancellation(id, comment ?? '');
      }

      return decision === 'approve'
        ? leaveApi.approve(
            id,
            overrideTeamCapacity ? { overrideTeamCapacity: true, overrideReason } : {},
          )
        : leaveApi.reject(id, comment ?? '');
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.leave });
      await queryClient.invalidateQueries({ queryKey: queryKeys.dashboard });
    },
  });
}

/**
 * Asks to cancel the signed-in employee's own approved leave.
 *
 * Invalidates the dashboards as well as leave, because the request appears in the approval
 * queue the moment it is made -- and does not touch the balance, which is the server's rule
 * rather than this hook's.
 */
export function useRequestLeaveCancellation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ id, reason }: { id: string; reason?: string }) =>
      leaveApi.requestCancellation(id, reason),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.leave });
      await queryClient.invalidateQueries({ queryKey: queryKeys.dashboard });
    },
  });
}

/**
 * The server's evaluation of a request the employee is still filling in.
 *
 * Only asked once the form names a type and dates, and kept while the next answer loads so
 * the panel does not blink empty on every keystroke.
 */
export function useLeavePreview(query: LeavePreviewQuery | null): UseQueryResult<LeavePreview> {
  return useQuery({
    queryKey: [...queryKeys.leave, 'preview', query],
    queryFn: () => (query ? leaveApi.preview(query) : Promise.reject(new Error('No request yet.'))),
    enabled: query !== null,
    placeholderData: (previous) => previous,
    staleTime: 0,
  });
}

/** The signed-in employee's leave year, added up by the server. */
export function useMyLeaveUsage(leaveYear?: number): UseQueryResult<LeaveUsageSummary> {
  return useQuery({
    queryKey: [...queryKeys.leave, 'usage', 'me', leaveYear ?? 'current'],
    queryFn: () => leaveApi.myUsage(leaveYear),
  });
}

/** Overlapping requests from the same team, grouped. Under `leave` so every decision refreshes it. */
export function useTeamConflicts(enabled = true): UseQueryResult<LeaveConflictGroup[]> {
  return useQuery({
    queryKey: [...queryKeys.leave, 'team-conflicts'],
    queryFn: () => leaveApi.teamConflicts(),
    enabled,
  });
}

/** The conflict groups one request belongs to, for the decision dialog. */
export function useRequestConflicts(
  id: string,
  enabled = true,
): UseQueryResult<LeaveConflictGroup[]> {
  return useQuery({
    queryKey: [...queryKeys.leave, 'team-conflicts', 'request', id],
    queryFn: () => leaveApi.requestConflicts(id),
    enabled,
  });
}

/** Keep one approved request, reject the listed conflicting ones. */
export function useResolveTeamConflict() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (body: ResolveTeamConflictBody) => leaveApi.resolveTeamConflict(body),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.leave });
      await queryClient.invalidateQueries({ queryKey: queryKeys.dashboard });
    },
  });
}

export function useTeams(enabled = true): UseQueryResult<Team[]> {
  return useQuery({ queryKey: queryKeys.teams, queryFn: () => teamsApi.list(), enabled });
}

/**
 * Every team change also invalidates leave: membership decides which requests conflict, so
 * the conflict view must not keep showing the old teams.
 */
function useTeamInvalidation(): () => Promise<void> {
  const queryClient = useQueryClient();

  return async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: queryKeys.teams }),
      queryClient.invalidateQueries({ queryKey: queryKeys.leave }),
    ]);
  };
}

export function useCreateTeam() {
  const invalidate = useTeamInvalidation();

  return useMutation({
    mutationFn: (body: { name: string; description?: string | null }) => teamsApi.create(body),
    onSuccess: invalidate,
  });
}

export function useUpdateTeam() {
  const invalidate = useTeamInvalidation();

  return useMutation({
    mutationFn: ({
      id,
      ...body
    }: {
      id: string;
      name?: string;
      description?: string | null;
      isActive?: boolean;
    }) => teamsApi.update(id, body),
    onSuccess: invalidate,
  });
}

export function useAssignTeamMember() {
  const invalidate = useTeamInvalidation();

  return useMutation({
    mutationFn: ({ teamId, userId }: { teamId: string; userId: string }) =>
      teamsApi.assign(teamId, userId),
    onSuccess: invalidate,
  });
}

export function useRemoveTeamMember() {
  const invalidate = useTeamInvalidation();

  return useMutation({
    mutationFn: ({ teamId, userId }: { teamId: string; userId: string }) =>
      teamsApi.remove(teamId, userId),
    onSuccess: invalidate,
  });
}

export function useProposeLeaveChange() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({
      body,
      id,
    }: {
      id: string;
      body: { startDate: string; endDate: string; note?: string };
    }) => leaveApi.proposeChange(id, body),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.leave });
      await queryClient.invalidateQueries({ queryKey: queryKeys.dashboard });
    },
  });
}

export function useRespondToLeaveProposal() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ accepted, id }: { id: string; accepted: boolean }) =>
      leaveApi.respondToProposal(id, accepted),
    onSuccess: async () => {
      // Accepting moves the dates, so the calendar and the balances move with it.
      await queryClient.invalidateQueries({ queryKey: queryKeys.leave });
      await queryClient.invalidateQueries({ queryKey: queryKeys.dashboard });
      await queryClient.invalidateQueries({ queryKey: queryKeys.calendar });
    },
  });
}

/** The manager asks for approved leave to be cancelled. Nothing changes until the employee agrees. */
export function useProposeLeaveCancellation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) =>
      leaveApi.proposeCancellation(id, reason),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.leave });
      await queryClient.invalidateQueries({ queryKey: queryKeys.dashboard });
      await queryClient.invalidateQueries({ queryKey: queryKeys.calendar });
    },
  });
}

/** Approved leave the signed-in person oversees, for the handover and the manager's controls. */
export function useOverseenLeave(enabled = true): UseQueryResult<LeaveRequest[]> {
  return useQuery({
    queryKey: [...queryKeys.leave, 'overseen'],
    queryFn: () => leaveApi.overseen(),
    enabled,
  });
}

/** Your own leave score for a month. */
export function useMyLeaveScore(month?: string): UseQueryResult<LeaveScore> {
  return useLeaveScore(undefined, month);
}

/** One person's leave score: your own with no employee, or a colleague's with one. */
export function useLeaveScore(
  employee?: string,
  month?: string,
  enabled = true,
): UseQueryResult<LeaveScore> {
  return useQuery({
    queryKey: [...queryKeys.leave, 'score', employee ?? 'me', month ?? 'current'],
    queryFn: () => leaveScoresApi.one(employee, month),
    staleTime: 5 * 60_000,
    enabled,
  });
}

/** Everybody's, for whoever may read everybody's leave. */
/**
 * The adjustments behind one person's score for one month -- who changed which deduction,
 * to what, and why. Only fetched for whoever holds `score:adjust`; the server refuses
 * everybody else.
 */
export function useScoreAdjustments(
  query: ScoreAdjustmentQuery,
  enabled = true,
): UseQueryResult<ScoreAdjustment[]> {
  return useQuery({
    queryKey: [...queryKeys.scoreAdjustments, query.scoreType, query.month, query.userId],
    queryFn: () => scoreAdjustmentsApi.list(query),
    select: (page) => page.items,
    enabled,
  });
}

/**
 * Saving or resetting an adjustment changes a score, so everything that shows one is
 * refreshed: both score lists, the employee's own cards, and the adjustments themselves.
 */
function useScoreAdjustmentInvalidation(): () => Promise<void> {
  const queryClient = useQueryClient();

  return async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: queryKeys.scoreAdjustments }),
      queryClient.invalidateQueries({ queryKey: queryKeys.attendance }),
      queryClient.invalidateQueries({ queryKey: queryKeys.leave }),
      queryClient.invalidateQueries({ queryKey: queryKeys.dashboard }),
    ]);
  };
}

export function useCreateScoreAdjustment() {
  const invalidate = useScoreAdjustmentInvalidation();

  return useMutation({
    mutationFn: (body: CreateScoreAdjustmentBody) => scoreAdjustmentsApi.create(body),
    onSuccess: invalidate,
  });
}

export function useUpdateScoreAdjustment() {
  const invalidate = useScoreAdjustmentInvalidation();

  return useMutation({
    mutationFn: ({
      body,
      id,
    }: {
      id: string;
      body: { adjustedDeduction?: number; adjustedCount?: number | null; reason: string };
    }) => scoreAdjustmentsApi.update(id, body),
    onSuccess: invalidate,
  });
}

export function useRemoveScoreAdjustment() {
  const invalidate = useScoreAdjustmentInvalidation();

  return useMutation({
    mutationFn: (id: string) => scoreAdjustmentsApi.remove(id),
    onSuccess: invalidate,
  });
}

export function useLeaveScores(month?: string, enabled = true): UseQueryResult<LeaveScore[]> {
  return useQuery({
    queryKey: [...queryKeys.leave, 'scores', month ?? 'current'],
    queryFn: () => leaveScoresApi.everyone(month),
    staleTime: 5 * 60_000,
    enabled,
  });
}

/** Edits a leave request the employee still owns: draft or awaiting a decision. */
export function useUpdateLeaveRequest() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ body, id }: { id: string; body: UpdateLeaveRequestBody }) =>
      leaveApi.update(id, body),
    onSuccess: async () => {
      // The reservation is rewritten, so balances move as well as the request itself.
      await queryClient.invalidateQueries({ queryKey: queryKeys.leave });
      await queryClient.invalidateQueries({ queryKey: queryKeys.dashboard });
      await queryClient.invalidateQueries({ queryKey: queryKeys.calendar });
    },
  });
}

/** Invites an employee. No account exists until the address is verified. */
/**
 * The signup queue. Polled as well as invalidated: a signup arrives without any action on
 * this browser's part, and the approver is often sitting on this page waiting for one.
 */
/**
 * Onboards an employee from the HR portal.
 *
 * Invalidates the directory and both dashboards: a new colleague changes the head count and
 * appears on the workforce board straight away.
 */
export function useCreateEmployee() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (body: CreateEmployeeInput) => employeesApi.create(body),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.employees }),
        queryClient.invalidateQueries({ queryKey: queryKeys.dashboard }),
        queryClient.invalidateQueries({ queryKey: queryKeys.attendance }),
      ]);
    },
  });
}

export function usePendingSignups(enabled = true) {
  return useQuery({
    queryKey: [...queryKeys.employees, 'signups'],
    queryFn: () => employeesApi.signups(),
    enabled,
  });
}

export function useApproveSignup() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ id, ...body }: ApproveSignupInput & { id: string }) =>
      employeesApi.approveSignup(id, body),
    onSuccess: async () => {
      // The directory gains a person and the queue loses one, so both are refetched --
      // and the bell, because approving is what clears the "waiting" notification.
      await queryClient.invalidateQueries({ queryKey: queryKeys.employees });
      await queryClient.invalidateQueries({ queryKey: queryKeys.notifications });
    },
  });
}

export function useRejectSignup() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (id: string) => employeesApi.rejectSignup(id),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.employees });
      await queryClient.invalidateQueries({ queryKey: queryKeys.notifications });
    },
  });
}

/**
 * Changes an access level.
 *
 * Invalidates the session as well as the directory, because the person whose level changed
 * may be looking at the application right now: their sidebar, their menus, and which routes
 * they may open are all read from the cached session, and the server has already started
 * answering according to the new level.
 */
/**
 * Updates the employment facts HR owns: employee ID, department, job title, joining date.
 *
 * Leave is invalidated alongside the directory because the joining date is where earned
 * leave starts counting. The figure itself is not recalculated by this request -- the accrual
 * job notices the changed start date and recounts on its next run, which is the next API
 * start, the nightly pass, or the button in Settings.
 */
export function useUpdateEmployeeDetails() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ id, ...body }: { id: string } & EmployeeEmploymentBody) =>
      employeesApi.update(id, body),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.employees }),
        queryClient.invalidateQueries({ queryKey: queryKeys.leave }),
        queryClient.invalidateQueries({ queryKey: queryKeys.dashboard }),
      ]);
    },
  });
}

export function useUpdateEmployeeRole() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ id, role }: { id: string; role: Role }) => employeesApi.updateRole(id, role),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.employees });
      await queryClient.invalidateQueries({ queryKey: ['session'] });
    },
  });
}

/** One person's access, for the permission editor. */
export function useEmployeePermissions(userId: string) {
  return useQuery({
    queryKey: [...queryKeys.employees, 'permissions', userId],
    queryFn: () => employeesApi.permissions(userId),
    enabled: userId.length > 0,
  });
}

/**
 * Saves a batch of switch changes.
 *
 * The employee queries are invalidated because a role change elsewhere clears overrides, and
 * the session because the editor never targets the signed-in person -- the server refuses
 * that -- but the guard resolves everybody else on their next request, and a person editing
 * from two tabs should see the same list in both.
 */
export function useSetEmployeePermissions() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ id, changes }: { id: string; changes: PermissionChange[] }) =>
      employeesApi.setPermissions(id, changes),
    onSuccess: async (result) => {
      queryClient.setQueryData([...queryKeys.employees, 'permissions', result.userId], result);
      await queryClient.invalidateQueries({ queryKey: queryKeys.employees });
    },
  });
}

/**
 * Disables an account or switches it back on.
 *
 * Invalidates the session alongside the directory for the same reason a level change does:
 * the person may be using the application right now, and disabling ends their session
 * server-side at once. Refetching is what turns that into a return to the login screen
 * rather than a page of requests that have quietly started failing.
 */
export function useUpdateEmployeeStatus() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ id, status }: { id: string; status: UserStatus }) =>
      employeesApi.updateStatus(id, status),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.employees });
      await queryClient.invalidateQueries({ queryKey: queryKeys.dashboard });
      await queryClient.invalidateQueries({ queryKey: ['session'] });
    },
  });
}

/** Offboards an employee. Reversible; see {@link useRestoreEmployee}. */
export function useRemoveEmployee() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (id: string) => employeesApi.remove(id),
    onSuccess: async () => {
      // The directory, the dashboard head counts, and the workforce board all stop
      // including this person, and each is cached separately.
      await queryClient.invalidateQueries({ queryKey: queryKeys.employees });
      await queryClient.invalidateQueries({ queryKey: queryKeys.dashboard });
      await queryClient.invalidateQueries({ queryKey: queryKeys.attendance });
    },
  });
}

export function useRestoreEmployee() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (id: string) => employeesApi.restore(id),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.employees });
      await queryClient.invalidateQueries({ queryKey: queryKeys.dashboard });
      await queryClient.invalidateQueries({ queryKey: queryKeys.attendance });
    },
  });
}

/** Deletes a removed employee for good. */
export function usePurgeEmployee() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ id, confirmName }: { id: string; confirmName: string }) =>
      employeesApi.purge(id, confirmName),
    onSuccess: async (_result, { id }) => {
      // Dropped rather than refetched: the record no longer exists, and a refetch of it
      // would only answer 404 for a page about to be left.
      queryClient.removeQueries({ queryKey: [...queryKeys.employees, 'detail', id] });
      await queryClient.invalidateQueries({ queryKey: queryKeys.employees });
      await queryClient.invalidateQueries({ queryKey: queryKeys.dashboard });
      await queryClient.invalidateQueries({ queryKey: queryKeys.attendance });
    },
  });
}

/**
 * A month's late report.
 *
 * Keyed by month, so switching months is instant once a month has been looked at and going
 * back to it costs nothing. Held longer than most queries because a closed month cannot
 * change -- only the current one can still gain a late day.
 */
export function useLateReport(month: string) {
  return useQuery({
    queryKey: [...queryKeys.attendance, 'late-report', month],
    queryFn: () => attendanceApi.lateReport(month),
  });
}

/* ------------------------------------------------------------------ *
 * Calendar
 * ------------------------------------------------------------------ */

/**
 * Everything on the calendar for one month's grid.
 *
 * The range covers the whole six-week grid rather than the calendar month, so entries in
 * the leading and trailing days of adjacent months are not silently missing. The range is
 * part of the key, which is what makes paging between months a cached navigation.
 */
export function useCalendarEntries(from: string, to: string): UseQueryResult<CalendarEvent[]> {
  return useQuery({
    queryKey: [...queryKeys.calendar, 'entries', from, to],
    queryFn: () => calendarApi.entries(from, to),
    select: (entries) => entries.map(toCalendarEvent),
  });
}

/** Company events by lifecycle, a page at a time -- the dashboard card and the history page. */
export function useCompanyEvents(
  page = 1,
  pageSize = 10,
  lifecycle?: readonly LifecycleStatus[],
): UseQueryResult<PaginatedResponse<CompanyEvent>> {
  return useQuery({
    queryKey: [...queryKeys.calendar, 'events', page, pageSize, lifecycle?.join(',') ?? 'all'],
    queryFn: () => calendarApi.events(page, pageSize, lifecycle),
  });
}

export function useUpcomingEvents(limit = 3): UseQueryResult<UpcomingEvent[]> {
  return useQuery({
    queryKey: [...queryKeys.calendar, 'upcoming', limit],
    queryFn: () => calendarApi.upcoming(limit),
    select: (entries) => entries.map(toUpcomingEvent),
  });
}

export function useCreateCompanyEvent() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (body: CompanyEventBody) => calendarApi.createEvent(body),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.calendar });
    },
  });
}

export function useUpdateCompanyEvent() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ body, id }: { id: string; body: Partial<CompanyEventBody> }) =>
      calendarApi.updateEvent(id, body),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.calendar });
    },
  });
}

export function useCancelCompanyEvent() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (id: string) => calendarApi.cancelEvent(id),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.calendar });
    },
  });
}

/**
 * Declares a public holiday.
 *
 * Lives beside the calendar hooks because the calendar's event dialog is where it is
 * created, but it invalidates configuration too: leave day counting reads holidays, so a
 * new one changes how a leave range is charged.
 */
export function useDeclareHoliday() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ date, name }: { name: string; date: string; description?: string }) =>
      holidaysApi.create(name, date),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.calendar });
      await queryClient.invalidateQueries({ queryKey: queryKeys.configuration });
      await queryClient.invalidateQueries({ queryKey: queryKeys.leave });
    },
  });
}

/* ------------------------------------------------------------------ *
 * Announcements
 * ------------------------------------------------------------------ */

export interface AnnouncementPage {
  items: Announcement[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export function useAnnouncements(
  page = 1,
  pageSize = 6,
  lifecycle?: readonly LifecycleStatus[],
): UseQueryResult<AnnouncementPage> {
  return useQuery({
    queryKey: [...queryKeys.announcements, 'list', page, pageSize, lifecycle?.join(',') ?? 'all'],
    queryFn: () => announcementsApi.list(page, pageSize, lifecycle),
    select: (response) => ({ ...response, items: response.items.map(toAnnouncement) }),
  });
}

/**
 * The dashboard's announcements: released, and current or upcoming.
 *
 * Its own endpoint rather than the first page of the list, because the list also carries
 * drafts, scheduled items and past ones for whoever manages announcements -- none of which
 * belong on a dashboard, and trimming them here would make the screen the judge of what is
 * past.
 */
export function useAnnouncementFeed(limit = 3): UseQueryResult<Announcement[]> {
  return useQuery({
    queryKey: [...queryKeys.announcements, 'feed', limit],
    queryFn: () => announcementsApi.feed(limit),
    select: (items) => items.map(toAnnouncement),
  });
}

export function useCreateAnnouncement() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (body: AnnouncementBody) => announcementsApi.create(body),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.announcements });
    },
  });
}

export function useUpdateAnnouncement() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ body, id }: { id: string; body: Partial<AnnouncementBody> }) =>
      announcementsApi.update(id, body),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.announcements });
    },
  });
}

export function useArchiveAnnouncement() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (id: string) => announcementsApi.archive(id),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.announcements });
    },
  });
}

/* ------------------------------------------------------------------ *
 * Polls
 * ------------------------------------------------------------------ */

export interface PollPage {
  items: Poll[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

/**
 * The poll board, with the running percentages and the caller's own answer.
 *
 * No adapter: the server already sends what the screen renders, percentages included, so
 * there is nothing for a client to recompute -- and therefore nothing for two clients to
 * disagree about.
 */
export function usePolls(page = 1, pageSize = 10): UseQueryResult<PollPage> {
  return useQuery({
    queryKey: [...queryKeys.polls, 'list', page, pageSize],
    queryFn: () => pollsApi.list(page, pageSize),
  });
}

export function useCreatePoll() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (body: PollBody) => pollsApi.create(body),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.polls });
    },
  });
}

export function useUpdatePoll() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ body, id }: { id: string; body: Partial<PollBody> }) =>
      pollsApi.update(id, body),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.polls });
    },
  });
}

export function useClosePoll() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (id: string) => pollsApi.close(id),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.polls });
    },
  });
}

export function useArchivePoll() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (id: string) => pollsApi.archive(id),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.polls });
    },
  });
}

/**
 * Casts or moves the caller's vote.
 *
 * The response is the whole poll with the new tally, so the board is refetched rather than
 * patched: the percentages depend on everybody's votes, not only this one, and a locally
 * adjusted figure would be wrong the moment somebody else answered.
 */
export function useCastVote() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ optionId, pollId }: { pollId: string; optionId: string }) =>
      pollsApi.vote(pollId, optionId),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.polls });
    },
  });
}

/* ------------------------------------------------------------------ *
 * API keys
 * ------------------------------------------------------------------ */

/** Every key, for the Integrations tab. Only fetched by somebody who may manage them. */
export function useApiKeys(enabled = true): UseQueryResult<ApiKey[]> {
  return useQuery({
    queryKey: queryKeys.apiKeys,
    queryFn: () => apiKeysApi.list(),
    enabled,
  });
}

/**
 * Minting a key. The result carries the secret exactly once; the list is refetched so the
 * new row appears, and the caller is responsible for showing the secret before it is gone.
 */
export function useCreateApiKey(): UseMutationResult<CreatedApiKey, Error, CreateApiKeyInput> {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (input: CreateApiKeyInput) => apiKeysApi.create(input),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.apiKeys });
    },
  });
}

export function useRevokeApiKey(): UseMutationResult<ApiKey, Error, string> {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (id: string) => apiKeysApi.revoke(id),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.apiKeys });
    },
  });
}

/* ------------------------------------------------------------------ *
 * Notifications
 * ------------------------------------------------------------------ */

export function useNotifications(category?: NotificationCategory): UseQueryResult<Notification[]> {
  return useQuery({
    queryKey: [...queryKeys.notifications, 'list', category ?? 'all'],
    queryFn: () => notificationsApi.list(category ? { category } : {}),
  });
}

/**
 * The bell badge and every sidebar count, from one request.
 *
 * Polled slowly as well as pushed: the stream delivers instantly, but a poll is what
 * recovers the counts if a connection was dropped while the tab was in the background.
 */
export function useNotificationCounts(): UseQueryResult<NotificationCounts> {
  return useQuery({
    queryKey: [...queryKeys.notifications, 'counts'],
    queryFn: () => notificationsApi.counts(),
    refetchInterval: 120_000,
  });
}

/** Opening the bell. Clears the badge and leaves the highlights alone. */
export function useMarkNotificationsSeen() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: () => notificationsApi.markSeen(),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.notifications });
    },
  });
}

/** Clicking an item, or visiting a section, which clears that section's count. */
export function useMarkNotificationsRead() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (body: { ids?: string[]; category?: NotificationCategory }) =>
      notificationsApi.markRead(body),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.notifications });
    },
  });
}

/* ------------------------------------------------------------------ *
 * Configuration
 *
 * Every mutation here invalidates the whole `configuration` key rather than one entry.
 * The lists are small and read constantly, and the alternative -- surgical invalidation --
 * gets a screen wrong the first time somebody adds a dependency between two of them.
 * ------------------------------------------------------------------ */

/** All holidays for a year, retired ones included, which is what the settings list needs. */
export function useHolidays(year: number, includeInactive = false) {
  return useQuery({
    queryKey: [...queryKeys.configuration, 'holidays', year, includeInactive],
    queryFn: () => configurationApi.holidays(year, includeInactive),
    staleTime: 5 * 60_000,
  });
}

/** The shift, grace period, breaks, and working days currently in force. */
export function useAttendancePolicy() {
  return useQuery({
    queryKey: [...queryKeys.configuration, 'attendance-policy'],
    queryFn: () => configurationApi.attendancePolicy(),
    staleTime: 5 * 60_000,
  });
}

export function useOrganizationSettings() {
  return useQuery({
    queryKey: [...queryKeys.configuration, 'organization'],
    queryFn: () => configurationApi.organization(),
    staleTime: 5 * 60_000,
  });
}

/** When the shift reminders go out. Read by the settings screen and by the profile card. */
export function useReminderSettings() {
  return useQuery({
    queryKey: [...queryKeys.configuration, 'reminders'],
    queryFn: () => configurationApi.reminders(),
    staleTime: 5 * 60_000,
  });
}

export function useUpdateReminderSettings() {
  const invalidate = useConfigurationInvalidation();

  return useMutation({
    mutationFn: (body: ReminderSettingsBody) => configurationApi.updateReminders(body),
    onSuccess: invalidate,
  });
}

/** Connecting or disconnecting the group clock-ins are posted to. Administrators only. */
export function useTelegramGroupLink() {
  return useMutation({ mutationFn: () => configurationApi.telegramGroupLink() });
}

export function useTelegramLeaveGroupLink() {
  return useMutation({ mutationFn: () => configurationApi.leaveGroupLink() });
}

export function useTelegramAnnouncementGroupLink() {
  return useMutation({ mutationFn: () => configurationApi.announcementGroupLink() });
}

export function useConnectTelegramAnnouncementGroup() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (chatId: string) => configurationApi.connectAnnouncementGroup(chatId),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.configuration });
    },
  });
}

export function useDisconnectTelegramAnnouncementGroup() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: () => configurationApi.disconnectAnnouncementGroup(),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.configuration });
    },
  });
}

export function useTestTelegramAnnouncementGroup() {
  return useMutation({ mutationFn: () => configurationApi.testAnnouncementGroup() });
}

export function useDisconnectTelegramLeaveGroup() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: () => configurationApi.disconnectLeaveGroup(),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.configuration });
    },
  });
}

export function useDisconnectTelegramGroup() {
  const invalidate = useConfigurationInvalidation();

  return useMutation({
    mutationFn: () => configurationApi.disconnectTelegramGroup(),
    onSuccess: invalidate,
  });
}

/** Saving the bot token, or clearing it with an empty string. Administrators only. */
export function useSetTelegramToken() {
  const invalidate = useConfigurationInvalidation();

  return useMutation({
    mutationFn: (token: string) => configurationApi.setTelegramToken(token),
    onSuccess: invalidate,
  });
}

/**
 * Connecting and disconnecting Telegram.
 *
 * Neither invalidates a query here. What changes is a fact about the signed-in person --
 * whether their reminders have somewhere to go -- and that lives in the session, which is
 * owned by `SessionProvider` and refreshed through its `reload`. The caller does that, for
 * the same reason editing your own name does: the header, the sidebar and every workforce
 * list read the one cached copy.
 */
export function useConnectTelegram() {
  return useMutation({ mutationFn: () => telegramApi.link() });
}

/**
 * Watches for the moment somebody presses Start in Telegram.
 *
 * Enabled only while a connect link is outstanding, because the rest of the time the answer
 * is already in the session and this would be a request every two seconds for nothing.
 *
 * `refetchIntervalInBackground` is left at its default, which is what makes this feel
 * immediate rather than merely eventual: while the person is in the Telegram app the browser
 * tab is hidden and nothing is polled, and returning to the tab refetches at once. So the
 * common path -- switch app, press Start, switch back -- is answered by the focus refetch,
 * and the interval is there for the case where both windows are visible at the same time.
 */
export function useTelegramLinkStatus(enabled: boolean) {
  return useQuery({
    queryKey: ['telegram', 'link-status'],
    queryFn: () => telegramApi.status(),
    enabled,
    refetchInterval: enabled ? 2_500 : false,
    // Never served from cache: the whole point is to notice a change made elsewhere.
    staleTime: 0,
    gcTime: 0,
  });
}

export function useDisconnectTelegram() {
  return useMutation({ mutationFn: () => telegramApi.unlink() });
}

/**
 * Invalidates the configuration lists, and whatever else reads the thing that changed.
 *
 * Shared by every hook below so that the fan-out is decided once. A leave type also touches
 * leave (allocations and the request form) and the dashboards (balance cards); the attendance
 * policy touches attendance and both dashboards, since the working week is what "absent" is
 * measured against.
 */
function useConfigurationInvalidation(...extra: readonly (readonly string[])[]) {
  const queryClient = useQueryClient();

  return async (): Promise<void> => {
    await queryClient.invalidateQueries({ queryKey: queryKeys.configuration });

    for (const key of extra) {
      await queryClient.invalidateQueries({ queryKey: key });
    }
  };
}

/**
 * Recalculates annual leave entitlements immediately.
 *
 * Invalidates leave and both dashboards, because an entitlement change moves a balance, the
 * employee's own card, and the HR panel all at once.
 */
export function useRecalculateEntitlements() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: () => leaveApi.recalculateEntitlements(),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.leave }),
        queryClient.invalidateQueries({ queryKey: queryKeys.dashboard }),
        queryClient.invalidateQueries({ queryKey: queryKeys.employees }),
      ]);
    },
  });
}

export function useCreateLeaveType() {
  const invalidate = useConfigurationInvalidation(queryKeys.leave, queryKeys.dashboard);

  return useMutation({
    mutationFn: (body: LeaveTypeBody) => configurationApi.createLeaveType(body),
    onSuccess: invalidate,
  });
}

export function useUpdateLeaveType() {
  const invalidate = useConfigurationInvalidation(queryKeys.leave, queryKeys.dashboard);

  return useMutation({
    mutationFn: ({
      id,
      ...body
    }: { id: string } & Partial<Omit<LeaveTypeBody, 'code'>> & { isActive?: boolean }) =>
      configurationApi.updateLeaveType(id, body),
    onSuccess: invalidate,
  });
}

/**
 * Writes a new policy version.
 *
 * Also invalidates attendance and the dashboards: the working week decides which days count
 * as absences, and the grace period decides who reads as late, so both are stale the moment
 * this succeeds.
 */
export function useUpdateAttendancePolicy() {
  const invalidate = useConfigurationInvalidation(
    queryKeys.attendance,
    queryKeys.dashboard,
    queryKeys.leave,
  );

  return useMutation({
    mutationFn: (body: AttendancePolicyBody) => configurationApi.updateAttendancePolicy(body),
    onSuccess: invalidate,
  });
}

/** Holidays change how a leave range is counted, so leave is invalidated with them. */
export function useUpdateHoliday() {
  const invalidate = useConfigurationInvalidation(queryKeys.leave, queryKeys.calendar);

  return useMutation({
    mutationFn: ({
      id,
      ...body
    }: {
      id: string;
      name?: string;
      holidayDate?: string;
      isActive?: boolean;
    }) => configurationApi.updateHoliday(id, body),
    onSuccess: invalidate,
  });
}

export function useUpdateOrganizationSettings() {
  const invalidate = useConfigurationInvalidation();

  return useMutation({
    mutationFn: (body: Partial<OrganizationSettings>) => configurationApi.updateOrganization(body),
    onSuccess: invalidate,
  });
}

/**
 * Names somebody's manager.
 *
 * Invalidates more than the employee record: the reporting line decides whose requests appear
 * in whose queue, so the pending list and the dashboards that count it are stale the moment
 * this succeeds.
 */
export function useSetManager(): UseMutationResult<
  AuthenticatedUser,
  Error,
  { id: string; managerUserId: string | null }
> {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ id, managerUserId }: { id: string; managerUserId: string | null }) =>
      employeesApi.setManager(id, managerUserId),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.employees }),
        queryClient.invalidateQueries({ queryKey: queryKeys.leave }),
        queryClient.invalidateQueries({ queryKey: queryKeys.dashboard }),
      ]);
    },
  });
}

/**
 * The signed-in person's own onboarding, or `{ onboarding: null }` for everybody who never
 * had one -- which is everybody who was here before onboarding existed.
 *
 * Not retried: a failure here must never hold the dashboard, which falls back to the ordinary
 * one rather than waiting on a checklist.
 */
export function useMyOnboarding(enabled = true) {
  return useQuery({
    queryKey: [...queryKeys.onboarding, 'me'],
    queryFn: () => onboardingApi.mine(),
    enabled,
    retry: false,
  });
}

export function useOnboardingFor(userId: string, enabled = true) {
  return useQuery({
    queryKey: [...queryKeys.onboarding, 'user', userId],
    queryFn: () => onboardingApi.forUser(userId),
    enabled: enabled && userId.length > 0,
  });
}

/** Everybody still being onboarded, for HR. */
export function useOnboardingsInProgress(enabled = true) {
  return useQuery({
    queryKey: [...queryKeys.onboarding, 'in-progress'],
    queryFn: () => onboardingApi.inProgress(),
    enabled,
  });
}

/**
 * Invalidates both halves of the checklist after anything that changes either: the record HR
 * keeps and the team group the last line reads from.
 */
function useOnboardingInvalidation(): () => Promise<void> {
  const queryClient = useQueryClient();

  return async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: queryKeys.onboarding }),
      queryClient.invalidateQueries({ queryKey: queryKeys.teamGroup }),
    ]);
  };
}

export function useSaveOnboarding(): UseMutationResult<
  Onboarding,
  Error,
  { userId: string; body: SaveOnboardingInput }
> {
  const invalidate = useOnboardingInvalidation();

  return useMutation({
    mutationFn: ({ body, userId }: { userId: string; body: SaveOnboardingInput }) =>
      onboardingApi.save(userId, body),
    onSuccess: invalidate,
  });
}

export function useCompleteOnboarding() {
  const invalidate = useOnboardingInvalidation();

  return useMutation({
    mutationFn: (userId: string) => onboardingApi.complete(userId),
    onSuccess: invalidate,
  });
}

export function useReopenOnboarding() {
  const invalidate = useOnboardingInvalidation();

  return useMutation({
    mutationFn: (userId: string) => onboardingApi.reopen(userId),
    onSuccess: invalidate,
  });
}

/**
 * Re-asked every few seconds while a link is waiting, and only then.
 *
 * Joining happens in Telegram, which tells the bot rather than the page; watching while a
 * link is live is what makes the line tick itself the moment the person is let in.
 */
function whileLinkIsLive(query: { state: { data?: TeamGroupStatus } }): number | false {
  return query.state.data?.state === 'LINK_SENT' ? 5_000 : false;
}

export function useMyTeamGroup(enabled = true) {
  return useQuery({
    queryKey: [...queryKeys.teamGroup, 'me'],
    queryFn: () => telegramApi.myTeamGroup(),
    enabled,
    retry: false,
    refetchInterval: whileLinkIsLive,
  });
}

export function useSendMyTeamGroupLink() {
  const invalidate = useOnboardingInvalidation();

  return useMutation({
    mutationFn: () => telegramApi.sendMyTeamGroupLink(),
    onSuccess: invalidate,
  });
}

export function useTeamGroupFor(userId: string, enabled = true) {
  return useQuery({
    queryKey: [...queryKeys.teamGroup, 'user', userId],
    queryFn: () => telegramApi.teamGroupFor(userId),
    enabled: enabled && userId.length > 0,
    retry: false,
  });
}

export function useInviteToTeamGroup() {
  const invalidate = useOnboardingInvalidation();

  return useMutation({
    mutationFn: (userId: string) => telegramApi.inviteToTeamGroup(userId),
    onSuccess: invalidate,
  });
}

/** Whether the bot can invite people into the team group. Administrators only. */
export function useTeamGroupHealth(enabled = true) {
  return useQuery({
    queryKey: [...queryKeys.teamGroup, 'health'],
    queryFn: () => configurationApi.teamGroupHealth(),
    enabled,
    retry: false,
  });
}

export function useTelegramTeamGroupLink() {
  return useMutation({ mutationFn: () => configurationApi.teamGroupLink() });
}

/** Connecting or disconnecting the team group changes the settings and every status. */
function useTeamGroupSettingsInvalidation(): () => Promise<void> {
  const queryClient = useQueryClient();

  return async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: queryKeys.configuration }),
      queryClient.invalidateQueries({ queryKey: queryKeys.teamGroup }),
      queryClient.invalidateQueries({ queryKey: queryKeys.onboarding }),
    ]);
  };
}

export function useConnectTelegramTeamGroup() {
  const invalidate = useTeamGroupSettingsInvalidation();

  return useMutation({
    mutationFn: (chatId: string) => configurationApi.connectTeamGroup(chatId),
    onSuccess: invalidate,
  });
}

export function useDisconnectTelegramTeamGroup() {
  const invalidate = useTeamGroupSettingsInvalidation();

  return useMutation({
    mutationFn: () => configurationApi.disconnectTeamGroup(),
    onSuccess: invalidate,
  });
}

export function useSetWelcomeMessages() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({
      directTemplate,
      groupTemplate,
    }: {
      groupTemplate: string | null;
      directTemplate: string | null;
    }) => configurationApi.setWelcomeMessages(groupTemplate, directTemplate),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.configuration }),
  });
}

export function useInviteEveryoneToTeamGroup() {
  const invalidate = useTeamGroupSettingsInvalidation();

  return useMutation({
    mutationFn: () => configurationApi.inviteEveryoneToTeamGroup(),
    onSuccess: invalidate,
  });
}
