import { type Actor, canApplyLeave, canManage, isLead } from '@repo/domain';
import type { SessionUser } from '@repo/types';

import type { IconName } from '@/design/icons';

/** The prototype's page keys (first hash segment), used for counts and `aria-current`. */
export type PageKey =
  | 'dashboard'
  | 'inbox'
  | 'attendance'
  | 'teamattendance'
  | 'team'
  | 'leaves'
  | 'calendar'
  | 'workforce'
  | 'onboarding'
  | 'information'
  | 'reading'
  | 'profile';

export const PATH: Record<PageKey, string> = {
  dashboard: '/dashboard',
  inbox: '/inbox',
  attendance: '/attendance',
  teamattendance: '/team-attendance',
  team: '/team',
  leaves: '/leaves',
  calendar: '/calendar',
  workforce: '/workforce',
  onboarding: '/onboarding',
  information: '/information',
  reading: '/reading',
  profile: '/profile',
};

export interface NavItem {
  key: PageKey;
  label: string;
  icon: IconName;
}

const item = (key: PageKey, label: string, icon: IconName): NavItem => ({ key, label, icon });
const DASHBOARD = item('dashboard', 'Dashboard', 'home');
const INBOX = item('inbox', 'Inbox', 'inbox');
const MY_ATTENDANCE = item('attendance', 'My Attendance', 'timesheet');
const TEAM_ATTENDANCE = item('teamattendance', 'Team attendance', 'team');
const MY_LEAVE = item('leaves', 'My Leave', 'leave');
const CALENDAR = item('calendar', 'Calendar', 'event');
const ONBOARDING = item('onboarding', 'Onboarding', 'tasks');

/**
 * Sidebar items (`navFor`, app.js:9; SPEC §6.2). Employees see Onboarding only until the HRMS
 * opens for them (`first`); a later item opens from its Inbox message.
 */
export function navFor(a: Actor, first = false): NavItem[] {
  const own = first ? [ONBOARDING] : [];
  const leave = canApplyLeave(a) ? [MY_LEAVE] : [];
  if (canManage(a))
    return [
      DASHBOARD,
      INBOX,
      MY_ATTENDANCE,
      TEAM_ATTENDANCE,
      item('team', 'Leave management', 'managed'),
      ...leave,
      CALENDAR,
      item('workforce', 'Team members', 'department'),
      ONBOARDING,
    ];
  if (isLead(a))
    return [
      DASHBOARD,
      INBOX,
      MY_ATTENDANCE,
      TEAM_ATTENDANCE,
      item('team', 'Team leave', 'managed'),
      ...leave,
      CALENDAR,
      ...own,
    ];

  return [DASHBOARD, INBOX, MY_ATTENDANCE, ...leave, CALENDAR, ...own];
}

export interface TabItem {
  key: PageKey;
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
/** Phone tab bar (`bottomBar`, mobile.js:38-41). Apply lives on My Leave as a phone-only button. */
export function tabsFor(a: Actor): TabItem[] {
  const home = tab('dashboard', 'Dashboard', 'home');
  const inbox = tab('inbox', 'Inbox', 'inbox');
  const att = tab('attendance', 'Attendance', 'timesheet');
  const mine = tab('leaves', 'My Leave', 'leave');
  const cal = tab('calendar', 'Calendar', 'event');
  const requests = tab('team', 'Requests', 'managed');
  // The Owner, and system accounts that cannot apply, get no My Leave (app.js:27).
  if (a.role === 'OWNER' || !canApplyLeave(a)) return [home, inbox, att, requests, cal];
  if (canManage(a)) return [home, inbox, att, requests, { ...cal, label: 'Events' }];
  if (isLead(a)) return [home, inbox, att, tab('team', 'Team leave', 'managed'), mine];

  return [home, inbox, att, mine, cal];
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

const TITLE: Partial<Record<PageKey, string>> = {
  leaves: 'My Leave',
  onboarding: 'Onboarding',
  information: 'Your information',
  reading: 'Your first day',
};

/** Page title for `document.title`: the nav label, else its own, else "Profile" (app.js:27-28). */
export function titleFor(pathname: string, a: Actor): string {
  const page = pageOf(pathname);

  return navFor(a).find((n) => n.key === page)?.label ?? (page && TITLE[page]) ?? 'Profile';
}

/** Screens with their own bottom action bar hide the tab bar (`ownActions`, mobile.js:44). */
export const ownActionsPath = (pathname: string): boolean =>
  /^\/(leaves\/apply\/?|workforce\/.+)$/.test(pathname); // every workforce/<sub>
