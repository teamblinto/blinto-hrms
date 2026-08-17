import type { Role } from '@/data/types';

export const ROUTES = {
  announcements: '/announcements',
  calendar: '/calendar',
  dashboard: '/dashboard',
  leaves: '/leaves',
  login: '/login',
  payroll: '/payroll',
  profile: '/profile',
  settings: '/settings',
  teamOperations: '/team-operations',
  teamOperationsDetails: '/team-operations/:employeeId',
  workforce: '/workforce',
  workforceNew: '/workforce/new',
} as const;

export interface NavItem {
  label: string;
  to: string;
  /** Roles allowed to see the entry; omitted means every role. */
  roles?: Role[];
}

const NAV_ITEMS: NavItem[] = [
  { label: 'Dashboard', to: ROUTES.dashboard },
  { label: 'Workforce', roles: ['hr', 'admin'], to: ROUTES.workforce },
  { label: 'Team Operations', roles: ['hr', 'admin'], to: ROUTES.teamOperations },
  { label: 'Leaves', to: ROUTES.leaves },
  { label: 'Payroll', to: ROUTES.payroll },
  { label: 'Calendar', to: ROUTES.calendar },
  { label: 'Announcements', to: ROUTES.announcements },
];

export function navItemsFor(role: Role): NavItem[] {
  return NAV_ITEMS.filter((item) => !item.roles || item.roles.includes(role));
}

export function isManager(role: Role): boolean {
  return role === 'hr' || role === 'admin';
}
