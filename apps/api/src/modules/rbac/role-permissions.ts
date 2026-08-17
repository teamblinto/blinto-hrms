import type { Role as WireRole } from '@repo/types';

import { Role } from '../../generated/prisma/enums';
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
export const ROLE_PERMISSIONS: Record<Role, readonly Permission[]> = {
  [Role.ADMIN]: ALL_PERMISSIONS,
  [Role.HR]: [
    Permission.USER_READ_SELF,
    Permission.USER_READ_ANY,
    Permission.USER_LIST,
    Permission.USER_UPDATE_ANY,
  ],
  [Role.EMPLOYEE]: [Permission.USER_READ_SELF],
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
