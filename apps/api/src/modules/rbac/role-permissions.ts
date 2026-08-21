import type { Role as WireRole } from '@repo/types';

import { Role } from '../../database/enums';
import { ALL_PERMISSIONS, Permission } from './permission';

/**
 * Fails to compile if the persisted role enum and the published wire contract drift
 * apart, which is the one way these two definitions could silently disagree.
 */
type AssertAssignable<TSource extends TTarget, TTarget> = TSource;
export type _RolesInSync = [AssertAssignable<Role, WireRole>, AssertAssignable<WireRole, Role>];

/**
 * The single source of truth for what each role may do.
 *
 * Keeping this in code rather than in the database means permission changes are
 * reviewed, versioned, and deployed like any other behaviour change, and authorization
 * costs no query. Swapping to database-backed roles later means replacing this lookup,
 * not rewriting the guards.
 */
/** Held by every role: acting on your own record. */
const SELF_PERMISSIONS: readonly Permission[] = [
  Permission.USER_READ_SELF,
  Permission.USER_UPDATE_SELF,
  Permission.ATTENDANCE_SELF,
  Permission.LEAVE_SELF,
];

export const ROLE_PERMISSIONS: Record<Role, readonly Permission[]> = {
  [Role.ADMIN]: ALL_PERMISSIONS,
  // HR runs the day-to-day: the whole workforce, attendance corrections, leave
  // decisions, and the configuration those depend on. What it deliberately lacks is
  // account control -- changing roles, suspending people -- which stays with
  // administrators. HR may admit a new employee but not decide what access they get:
  // approving with anything above EMPLOYEE needs USER_MANAGE_ROLES, which only an
  // administrator holds.
  [Role.HR]: [
    ...SELF_PERMISSIONS,
    Permission.USER_READ_ANY,
    Permission.USER_LIST,
    Permission.USER_UPDATE_ANY,
    Permission.SIGNUP_APPROVE,
    Permission.ATTENDANCE_BOARD,
    Permission.ATTENDANCE_READ_ANY,
    Permission.ATTENDANCE_CORRECT,
    Permission.LEAVE_READ_ANY,
    Permission.LEAVE_APPROVE,
    Permission.LEAVE_MANAGE_BALANCE,
    Permission.CONFIG_LEAVE_TYPES,
    Permission.CONFIG_HOLIDAYS,
    Permission.CONFIG_ATTENDANCE_POLICY,
    // HR runs internal communications: the broadcasts and the shared calendar.
    Permission.ANNOUNCEMENT_MANAGE,
    Permission.EVENT_MANAGE,
    Permission.AUDIT_READ,
  ],
  // Employees can also see the workforce board, which the dashboard shows to everyone.
  // The board only, not `ATTENDANCE_READ_ANY`: "who is in right now" is a shared fact,
  // while "when did she arrive every day last month" is not.
  [Role.EMPLOYEE]: [...SELF_PERMISSIONS, Permission.ATTENDANCE_BOARD],
};

export function permissionsForRole(role: Role): readonly Permission[] {
  return ROLE_PERMISSIONS[role];
}

export function roleHasPermission(role: Role, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role].includes(permission);
}

export function roleHasEveryPermission(role: Role, permissions: readonly Permission[]): boolean {
  return permissions.every((permission) => roleHasPermission(role, permission));
}
