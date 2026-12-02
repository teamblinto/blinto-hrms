import { type Actor, canApplyLeave, canManage, isLead } from '@repo/domain';
import type { SessionUser } from '@repo/types';

import type { IconName } from '@/design/icons';

/** The prototype's page keys (first hash segment), used for counts and `aria-current`. */
export type PageKey =
  | 'dashboard'
  | 'attendance'
  | 'teamattendance'
  | 'team'
  | 'leaves'
  | 'calendar'
  | 'workforce'
  | 'profile';

export const PATH: Record<PageKey, string> = {
  dashboard: '/dashboard',
  attendance: '/attendance',
  teamattendance: '/team-attendance',
  team: '/team',
  leaves: '/leaves',
  calendar: '/calendar',
  workforce: '/workforce',
  profile: '/profile',
};

export interface NavItem {
  key: PageKey;
  label: string;
  icon: IconName;
}

const item = (key: PageKey, label: string, icon: IconName): NavItem => ({ key, label, icon });
const DASHBOARD = item('dashboard', 'Dashboard', 'home');
const MY_ATTENDANCE = item('attendance', 'My Attendance', 'timesheet');
const TEAM_ATTENDANCE = item('teamattendance', 'Team attendance', 'team');
const MY_LEAVE = item('leaves', 'My Leave', 'calendar');
const CALENDAR = item('calendar', 'Calendar', 'event');

/** Sidebar items (`navFor`, app.js:9; SPEC §6.2). */
export function navFor(a: Actor): NavItem[] {
  const leave = canApplyLeave(a) ? [MY_LEAVE] : [];
  if (canManage(a))
    return [
      DASHBOARD,
      MY_ATTENDANCE,
      TEAM_ATTENDANCE,
      item('team', 'Leave management', 'managed'),
      ...leave,
      CALENDAR,
      item('workforce', 'Team members', 'team'),
    ];
  if (isLead(a))
    return [
      DASHBOARD,
      MY_ATTENDANCE,
      TEAM_ATTENDANCE,
      item('team', 'Team leave', 'managed'),
      ...leave,
      CALENDAR,
    ];

  return [DASHBOARD, MY_ATTENDANCE, ...leave, CALENDAR];
}

export interface TabItem {
  key: PageKey | 'apply';
  label: string;
  icon: IconName;
  to: string;
}

const tab = (key: PageKey, label: string, icon: IconName): TabItem => ({
  key,
  label,
  icon,
  to: PATH[key],
});
const APPLY: TabItem = { key: 'apply', label: 'Apply', icon: 'plus', to: '/leaves/apply' };

/** Phone tab bar (`bottomBar`, mobile.js:38-41; SPEC §6.2). */
export function tabsFor(a: Actor): TabItem[] {
  const home = tab('dashboard', 'Dashboard', 'home');
  const att = tab('attendance', 'Attendance', 'timesheet');
  const mine = tab('leaves', 'My Leave', 'calendar');
  const cal = tab('calendar', 'Calendar', 'event');
  const requests = tab('team', 'Requests', 'managed');
  // The Owner, and system accounts that cannot apply, get no Apply or My Leave (app.js:27).
  if (a.role === 'OWNER' || !canApplyLeave(a))
    return [home, att, requests, cal, tab('workforce', 'Team', 'team')];
  if (canManage(a)) return [home, att, APPLY, requests, mine];
  if (isLead(a)) return [home, att, APPLY, tab('team', 'Team leave', 'managed'), mine];

  return [home, att, APPLY, mine, cal];
}

const ROLE_LABEL = { HR: 'Human Resources', ADMIN: 'Admin', OWNER: 'Owner' } as const;

/** The account button's second line (data.js:37-45 labels, by role, then lead, then type). */
export function roleLabel(u: SessionUser): string {
  if (u.role !== 'EMPLOYEE') return ROLE_LABEL[u.role];
  if (u.leadsDepartmentId) return 'Line manager';
  if (u.employmentType === 'PROBATION') return 'Probation employee';
  if (u.employmentType === 'INTERN') return 'Intern';

  return 'Employee';
}

/** The page key of a path: its first segment, mapped back to the prototype's names. */
export function pageOf(pathname: string): PageKey | null {
  const first = `/${pathname.split('/')[1] ?? ''}`;
  const hit = (Object.entries(PATH) as [PageKey, string][]).find(([, p]) => p === first);

  return hit ? hit[0] : null;
}

/** Page title for `document.title`: the nav label, else "My Leave" or "Profile" (app.js:27-28). */
export function titleFor(pathname: string, a: Actor): string {
  const page = pageOf(pathname);

  return (
    navFor(a).find((n) => n.key === page)?.label ?? (page === 'leaves' ? 'My Leave' : 'Profile')
  );
}

/** Screens with their own bottom action bar hide the tab bar (`ownActions`, mobile.js:44). */
export const ownActionsPath = (pathname: string): boolean =>
  /^\/(leaves\/apply\/?|workforce\/.+)$/.test(pathname); // every workforce/<sub>
