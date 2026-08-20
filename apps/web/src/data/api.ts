import type {
  Announcement,
  ApproveSignupInput,
  AttendanceDay,
  AuthenticatedUser,
  AuthSessionResponse,
  CalendarEntry,
  CompanyEvent,
  EmployeeDashboard,
  GoogleSignInResponse,
  Holiday,
  LeaveBalance as ApiLeaveBalance,
  LeaveRequest as ApiLeaveRequest,
  LeaveType,
  NamedOption,
  Notification,
  NotificationCategory,
  NotificationCounts,
  PaginatedResponse,
  PendingSignup,
  TeamDashboard,
  TodayAttendance,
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

  me: (signal?: AbortSignal): Promise<AuthenticatedUser> =>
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
};

export interface CreateLeaveRequestBody {
  leaveTypeId: string;
  startDate: string;
  endDate: string;
  reason: string;
  urgency?: 'REGULAR' | 'EMERGENCY';
  submit?: boolean;
}

export interface UpdateLeaveRequestBody {
  leaveTypeId?: string;
  startDate?: string;
  endDate?: string;
  reason?: string;
  urgency?: 'REGULAR' | 'EMERGENCY';
}

export const leaveApi = {
  myBalances: (): Promise<ApiLeaveBalance[]> => apiRequest('/leave/balances/me'),

  balancesFor: (userId: string): Promise<ApiLeaveBalance[]> =>
    apiRequest(`/leave/balances/${userId}`),

  myRequests: (page = 1, pageSize = 20): Promise<PaginatedResponse<ApiLeaveRequest>> =>
    apiRequest('/leave/requests', { query: { page, pageSize } }),

  pending: (): Promise<ApiLeaveRequest[]> => apiRequest('/leave/requests/pending'),

  create: (body: CreateLeaveRequestBody): Promise<ApiLeaveRequest> =>
    apiRequest('/leave/requests', { method: 'POST', body }),

  /** Only while the request is still a draft or pending, and only your own. */
  update: (id: string, body: UpdateLeaveRequestBody): Promise<ApiLeaveRequest> =>
    apiRequest(`/leave/requests/${id}`, { method: 'PATCH', body }),

  approve: (id: string, comment?: string): Promise<ApiLeaveRequest> =>
    apiRequest(`/leave/requests/${id}/approve`, { method: 'POST', body: { comment } }),

  reject: (id: string, comment: string): Promise<ApiLeaveRequest> =>
    apiRequest(`/leave/requests/${id}/reject`, { method: 'POST', body: { comment } }),

  cancel: (id: string): Promise<ApiLeaveRequest> =>
    apiRequest(`/leave/requests/${id}/cancel`, { method: 'POST' }),
};

export interface EmployeeFilters {
  page?: number;
  pageSize?: number;
  search?: string;
  departmentId?: string;
  designationId?: string;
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
      },
    }),

  get: (id: string): Promise<AuthenticatedUser> => apiRequest(`/users/${id}`),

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
};

/**
 * File exports.
 *
 * Grouped rather than hung off each feature's object because they behave differently from
 * every other call here: nothing is returned to render, the browser saves a file instead.
 */
export const exportsApi = {
  /** Own requests, or everyone's for HR and administrators. */
  leaveRequests: (status?: string): Promise<void> =>
    downloadFile('/leave/requests/export', { status }),

  attendance: (from: string, to: string, userId?: string): Promise<void> =>
    downloadFile('/attendance/export', { from, to, userId }),

  calendar: (from: string, to: string): Promise<void> =>
    downloadFile('/calendar/export', { from, to }),
};

export const configurationApi = {
  departments: (): Promise<NamedOption[]> => apiRequest('/configuration/departments'),
  designations: (): Promise<NamedOption[]> => apiRequest('/configuration/designations'),
  leaveTypes: (): Promise<LeaveType[]> => apiRequest('/configuration/leave-types'),
  holidays: (year?: number): Promise<Holiday[]> =>
    apiRequest('/configuration/holidays', { query: { year } }),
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
}

export const announcementsApi = {
  list: (page = 1, pageSize = 6): Promise<PaginatedResponse<Announcement>> =>
    apiRequest('/announcements', { query: { page, pageSize } }),

  feed: (): Promise<Announcement[]> => apiRequest('/announcements/feed'),

  create: (body: AnnouncementBody): Promise<Announcement> =>
    apiRequest('/announcements', { method: 'POST', body }),

  update: (id: string, body: Partial<AnnouncementBody>): Promise<Announcement> =>
    apiRequest(`/announcements/${id}`, { method: 'PATCH', body }),

  /** Withdraws it. The row is archived, not deleted. */
  archive: (id: string): Promise<void> =>
    apiRequest(`/announcements/${id}`, { method: 'DELETE' }),
};

/** Declaring a public holiday, which is what the calendar's "Public Holiday" type does. */
export const holidaysApi = {
  create: (name: string, holidayDate: string, description?: string): Promise<Holiday> =>
    apiRequest('/configuration/holidays', {
      method: 'POST',
      body: { name, holidayDate, description },
    }),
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
