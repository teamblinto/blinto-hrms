import navAnnouncementsActive from '@/assets/icons/nav-announcements-active.svg';
import navAnnouncements from '@/assets/icons/nav-announcements.svg';
import navAttendanceActive from '@/assets/icons/nav-attendance-active.svg';
import navAttendance from '@/assets/icons/nav-attendance.svg';
import navCalendarActive from '@/assets/icons/nav-calendar-active.svg';
import navCalendar from '@/assets/icons/nav-calendar.svg';
import navDashboardActive from '@/assets/icons/nav-dashboard-active.svg';
import navDashboard from '@/assets/icons/nav-dashboard.svg';
import navLeaveHistoryActive from '@/assets/icons/nav-leave-history-active.svg';
import navLeaveHistory from '@/assets/icons/nav-leave-history.svg';
import navLeavesActive from '@/assets/icons/nav-leaves-active.svg';
import navLeaves from '@/assets/icons/nav-leaves.svg';
import navManagersActive from '@/assets/icons/nav-managers-active.svg';
import navManagers from '@/assets/icons/nav-managers.svg';
import navPermissionsActive from '@/assets/icons/nav-permissions-active.svg';
import navPermissions from '@/assets/icons/nav-permissions.svg';
import navPollsActive from '@/assets/icons/nav-polls-active.svg';
import navPolls from '@/assets/icons/nav-polls.svg';
import navReportsActive from '@/assets/icons/nav-reports-active.svg';
import navReports from '@/assets/icons/nav-reports.svg';
import navTeamOperationsActive from '@/assets/icons/nav-team-operations-active.svg';
import navTeamOperations from '@/assets/icons/nav-team-operations.svg';
import navWorkforceActive from '@/assets/icons/nav-workforce-active.svg';
import navWorkforce from '@/assets/icons/nav-workforce.svg';
import type { Permission } from '@repo/types';

import type { CurrentUser } from '@/data/types';
import { can } from '@/features/auth/permissions';

export const ROUTES = {
  announcements: '/announcements',
  /**
   * A person's attendance history, day by day, with the filters and the export.
   *
   * One route for every role. An employee sees their own; HR and administrators pick whose
   * with `?employee=<id>`, which the server enforces rather than the client -- the endpoint
   * refuses a colleague's id without `attendance:read:any`.
   */
  attendance: '/attendance',
  /**
   * Everybody's attendance score for a month, for HR and administrators.
   *
   * Its own page rather than a panel on the dashboard: an employee's own score belongs beside
   * their own day, while the organisation's is a list somebody sits down with.
   */
  attendanceScores: '/attendance-scores',
  /** On time, late, absent and leave across the company. HR and administrators. */
  attendanceReports: '/attendance-reports',
  calendar: '/calendar',
  dashboard: '/dashboard',
  /**
   * Every company event, current, upcoming and past. Reached from the dashboard's events
   * card rather than the sidebar: the calendar is where events are browsed, and this is
   * where they are looked back on.
   */
  events: '/events',
  leaves: '/leaves',
  /** The organisation's leave history, for HR and administrators. */
  leaveHistory: '/leave-history',
  /** Everybody's leave score for a month, for HR and administrators. Reached from the card. */
  leaveScores: '/leave-scores',
  login: '/login',
  /**
   * Who reports to whom, one row per employee.
   *
   * The reporting line is editable on each employee's own page too. This exists because that
   * is the wrong shape for setting the chart up or auditing it: "who still has no manager" is
   * a question about everybody at once, and opening thirty profiles to answer it is how a
   * chart goes stale.
   */
  managers: '/managers',
  /*
   * Payroll is hidden for now: the screens exist but run entirely on fixtures, and a menu
   * item leading to invented salary figures is worse than no menu item. The route is kept
   * out of `app.tsx` as well, so the path 404s rather than rendering fiction to anyone who
   * types it or still has it bookmarked.
   *
   * Restoring it is two lines: this entry back into `NAV_ITEMS`, and the `<Route>` back into
   * `app.tsx`. Nothing under `features/payroll/` has been deleted.
   */
  payroll: '/payroll',
  /** Who may do what: the list of people, and one person's switches. Administrators only. */
  permissions: '/permissions',
  permissionsFor: '/permissions/:userId',
  /** Questions put to the organisation, with their running results. */
  polls: '/polls',
  profile: '/profile',
  settings: '/settings',
  teamOperations: '/team-operations',
  workforce: '/workforce',
  /**
   * One employee's record, opened from the workforce table or the approval queue.
   *
   * Under `/workforce` rather than `/team-operations` because it is a person, not a decision:
   * the previous route sat under Team Operations and was passed a *leave request* id while its
   * parameter was named `employeeId`, which is the kind of mismatch that only survives while
   * the page is running on fixtures.
   */
  workforceMember: '/workforce/:userId',
} as const;

/**
 * Which notification category a section's count comes from.
 *
 * Only sections with a backend behind them carry one; payroll has no notifications
 * because it has no server-side events to produce them.
 */
export type NavCategory = 'LEAVE' | 'ANNOUNCEMENT' | 'CALENDAR' | 'WORKFORCE';

export interface NavItem {
  label: string;
  to: string;
  /**
   * The 24px glyph beside the label, and the *only* thing identifying the item once the
   * sidebar is collapsed to its rail. Required for that reason: an item added without one
   * would be an unlabelled blank square rather than a missing decoration.
   *
   * The resting state: a grey outline, `#45474C`, as the design draws it.
   */
  icon: string;
  /**
   * The same glyph filled in, shown while the item is the page you are on.
   *
   * A second file rather than a colour applied to the first, because the design's selected
   * icon is a different drawing: the outline becomes one solid shape in the brand blue, with
   * the detail knocked out of it rather than stroked. No filter over the outline version
   * produces that, and tinting an outline blue is not the same signal.
   *
   * Every item has one. The five the design draws come from Figma; the rest are the same two
   * cuts taken from the glyphs already here -- see `nav-*-active.svg` and the note in the
   * sidebar. Still optional in the type so that adding an entry is never blocked on artwork:
   * an item without one keeps its outline while selected and says which page you are on
   * through the white card and the bolder label instead.
   */
  activeIcon?: string;
  /**
   * The capability that opens the entry; omitted means everyone signed in.
   *
   * A capability rather than a role list, because two people with the same role can hold
   * different ones now. The route behind it asks the same question, and the server asks it
   * again, so this only decides what is drawn.
   */
  requires?: Permission;
  /** Unread notifications in this category are counted beside the label. */
  category?: NavCategory;
  /**
   * A count that is work rather than news: the leave requests waiting on this reader.
   *
   * Separate from `category` because the two numbers behave differently. A notification
   * count is retired by reading it, so it answers "has anything happened since you looked".
   * This one is retired only by deciding the requests, so it answers "is anybody waiting on
   * you" -- and it survives a glance at another page, which is exactly what the unread count
   * could not do.
   */
  badge?: 'LEAVE_QUEUE';
}

const NAV_ITEMS: NavItem[] = [
  { activeIcon: navDashboardActive, icon: navDashboard, label: 'Dashboard', to: ROUTES.dashboard },
  /*
   * No notification category, deliberately. `ATTENDANCE` notifications are every clock-in
   * and clock-out in the organisation, delivered to everybody; a count of those beside this
   * item would be a number in the dozens by mid-morning and would mean nothing.
   */
  {
    activeIcon: navAttendanceActive,
    icon: navAttendance,
    label: 'Attendance',
    to: ROUTES.attendance,
  },
  {
    activeIcon: navReportsActive,
    icon: navReports,
    label: 'Attendance Reports',
    requires: 'attendance:read:any',
    to: ROUTES.attendanceReports,
  },
  {
    activeIcon: navWorkforceActive,
    category: 'WORKFORCE',
    icon: navWorkforce,
    label: 'Workforce',
    requires: 'user:list',
    to: ROUTES.workforce,
  },
  /*
   * `leave:approve:reports` rather than `leave:approve`, which is what opens this to a
   * manager. The broad capability implies the narrow one, so HR and administrators still see
   * it; what changes is that the page is scoped to whatever the viewer may actually decide.
   */
  {
    activeIcon: navTeamOperationsActive,
    category: 'LEAVE',
    icon: navTeamOperations,
    label: 'Team Operations',
    requires: 'leave:approve:reports',
    to: ROUTES.teamOperations,
  },
  /*
   * "My Leaves", because that is all it shows.
   *
   * The screen lists the signed-in person's own requests -- an HR user opening it sees their
   * own leave, not the team's -- and "Employee Leaves" beside it is everybody else's. Two
   * pages, because they are read for different reasons: one to file and follow your own,
   * the other to see what the people you oversee asked for.
   */
  {
    activeIcon: navLeavesActive,
    category: 'LEAVE',
    icon: navLeaves,
    label: 'My Leaves',
    to: ROUTES.leaves,
  },
  /*
   * The report-scoped capability rather than `leave:read:any`, which is what opens this to a
   * manager. The page is scoped by the server: a manager sees their reports' leave, HR and
   * the administrators see everybody's -- and never the reader's own.
   */
  {
    activeIcon: navLeaveHistoryActive,
    badge: 'LEAVE_QUEUE',
    icon: navLeaveHistory,
    label: 'Employee Leaves',
    requires: 'leave:approve:reports',
    to: ROUTES.leaveHistory,
  },
  {
    activeIcon: navCalendarActive,
    category: 'CALENDAR',
    icon: navCalendar,
    label: 'Calendar',
    to: ROUTES.calendar,
  },
  {
    activeIcon: navAnnouncementsActive,
    category: 'ANNOUNCEMENT',
    icon: navAnnouncements,
    label: 'Announcements',
    to: ROUTES.announcements,
  },
  /*
   * Visible to every role, because a poll is put to the whole organisation: an employee who
   * could not reach the page could not answer the question being asked of them.
   *
   * No notification category. The counts come from the notification table's own enum, and a
   * poll produces no notifications yet -- an entry carrying a badge that could never appear
   * would be a promise the sidebar cannot keep.
   */
  { activeIcon: navPollsActive, icon: navPolls, label: 'Polls', to: ROUTES.polls },
  /*
   * Administrators only, by the one capability that is never handed out. The entry lists
   * people; the switches themselves are on each person's page.
   */
  /*
   * Administrators by default, by the capability that guards the write itself. Naming a
   * manager hands that manager an approval queue, so it is handed out like access rather
   * than like an employee detail -- and can be granted to HR from the permission editor.
   */
  {
    activeIcon: navManagersActive,
    icon: navManagers,
    label: 'Managers',
    requires: 'user:manage:manager',
    to: ROUTES.managers,
  },
  {
    activeIcon: navPermissionsActive,
    icon: navPermissions,
    label: 'Permissions',
    requires: 'permission:manage',
    to: ROUTES.permissions,
  },
];

export function navItemsFor(user: Pick<CurrentUser, 'permissions'>): NavItem[] {
  return NAV_ITEMS.filter((item) => !item.requires || can(user, item.requires));
}
