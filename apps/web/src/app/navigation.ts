import navAnnouncements from '@/assets/icons/nav-announcements.svg';
import navAttendance from '@/assets/icons/nav-attendance.svg';
import navCalendar from '@/assets/icons/nav-calendar.svg';
import navDashboard from '@/assets/icons/nav-dashboard.svg';
import navLeaveHistory from '@/assets/icons/nav-leave-history.svg';
import navLeaves from '@/assets/icons/nav-leaves.svg';
import navPolls from '@/assets/icons/nav-polls.svg';
import navTeamOperations from '@/assets/icons/nav-team-operations.svg';
import navWorkforce from '@/assets/icons/nav-workforce.svg';
import type { Role } from '@/data/types';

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
  calendar: '/calendar',
  dashboard: '/dashboard',
  leaves: '/leaves',
  /** The organisation's leave history, for HR and administrators. */
  leaveHistory: '/leave-history',
  login: '/login',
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
   */
  icon: string;
  /** Roles allowed to see the entry; omitted means every role. */
  roles?: Role[];
  /** Unread notifications in this category are counted beside the label. */
  category?: NavCategory;
}

const NAV_ITEMS: NavItem[] = [
  { icon: navDashboard, label: 'Dashboard', to: ROUTES.dashboard },
  /*
   * No notification category, deliberately. `ATTENDANCE` notifications are every clock-in
   * and clock-out in the organisation, delivered to everybody; a count of those beside this
   * item would be a number in the dozens by mid-morning and would mean nothing.
   */
  { icon: navAttendance, label: 'Attendance', to: ROUTES.attendance },
  {
    category: 'WORKFORCE',
    icon: navWorkforce,
    label: 'Workforce',
    roles: ['hr', 'admin'],
    to: ROUTES.workforce,
  },
  {
    category: 'LEAVE',
    icon: navTeamOperations,
    label: 'Team Operations',
    roles: ['hr', 'admin'],
    to: ROUTES.teamOperations,
  },
  /*
   * "My Leaves", because that is all it has ever shown.
   *
   * The screen lists the signed-in person's own requests -- an HR user opening it sees their
   * own leave, not the team's -- and calling it "Leaves" beside a Leave History entry that
   * does show everybody's would leave the two indistinguishable from the sidebar.
   */
  { category: 'LEAVE', icon: navLeaves, label: 'My Leaves', to: ROUTES.leaves },
  {
    icon: navLeaveHistory,
    label: 'Leave History',
    roles: ['hr', 'admin'],
    to: ROUTES.leaveHistory,
  },
  { category: 'CALENDAR', icon: navCalendar, label: 'Calendar', to: ROUTES.calendar },
  {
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
  { icon: navPolls, label: 'Polls', to: ROUTES.polls },
];

export function navItemsFor(role: Role): NavItem[] {
  return NAV_ITEMS.filter((item) => !item.roles || item.roles.includes(role));
}

export function isManager(role: Role): boolean {
  return role === 'hr' || role === 'admin';
}
