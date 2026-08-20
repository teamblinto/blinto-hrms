import {
  useMutation,
  useQuery,
  useQueryClient,
  type UseMutationResult,
  type UseQueryResult,
} from '@tanstack/react-query';
import type {
  ApproveSignupInput,
  EmployeeDashboard,
  Notification,
  NotificationCategory,
  NotificationCounts,
  TeamDashboard,
} from '@repo/types';

import { toAnnouncement, toCalendarEvent, toUpcomingEvent } from './adapters';
import {
  announcementsApi,
  attendanceApi,
  calendarApi,
  configurationApi,
  dashboardApi,
  employeesApi,
  holidaysApi,
  leaveApi,
  notificationsApi,
  type AnnouncementBody,
  type CompanyEventBody,
  type CreateLeaveRequestBody,
  type UpdateLeaveRequestBody,
  type EmployeeFilters,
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
  notifications: ['notifications'] as const,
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

export function useMyLeaveRequests(page = 1, pageSize = 20) {
  return useQuery({
    queryKey: [...queryKeys.leave, 'requests', 'me', page, pageSize],
    queryFn: () => leaveApi.myRequests(page, pageSize),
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

export function useLeaveTypes() {
  return useQuery({
    queryKey: [...queryKeys.configuration, 'leave-types'],
    queryFn: () => configurationApi.leaveTypes(),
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
}

export function useReviewLeaveRequest() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ comment, decision, id }: ReviewLeaveInput) =>
      decision === 'approve'
        ? leaveApi.approve(id, comment)
        : leaveApi.reject(id, comment ?? ''),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.leave });
      await queryClient.invalidateQueries({ queryKey: queryKeys.dashboard });
    },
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

export function useAnnouncements(page = 1, pageSize = 6): UseQueryResult<AnnouncementPage> {
  return useQuery({
    queryKey: [...queryKeys.announcements, 'list', page, pageSize],
    queryFn: () => announcementsApi.list(page, pageSize),
    select: (response) => ({ ...response, items: response.items.map(toAnnouncement) }),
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
 * Notifications
 * ------------------------------------------------------------------ */

export function useNotifications(
  category?: NotificationCategory,
): UseQueryResult<Notification[]> {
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
