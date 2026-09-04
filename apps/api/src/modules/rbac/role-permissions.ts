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
  // Answering a poll is acting on your own record in the same sense: it is your own vote,
  // and a poll the workforce could not answer would measure nothing.
  Permission.POLL_VOTE,
];

export const ROLE_PERMISSIONS: Record<Role, readonly Permission[]> = {
  [Role.ADMIN]: ALL_PERMISSIONS,
  // HR runs the day-to-day: the whole workforce, attendance corrections, leave
  // decisions, and the configuration those depend on. What it deliberately lacks is the
  // organisation's own structure, which stays with administrators.
  //
  // Two account-shaped powers HR does hold, both bounded by ASSIGNABLE_ROLES below
  // rather than by the capability alone: granting access levels up to HR, and
  // offboarding. Somebody joining or leaving is an HR event, not an administrative one.
  // The bound is what matters -- any capability HR could point at an administrator's
  // account would be a way around the split.
  [Role.HR]: [
    ...SELF_PERMISSIONS,
    Permission.USER_READ_ANY,
    Permission.USER_LIST,
    Permission.USER_UPDATE_ANY,
    Permission.SIGNUP_APPROVE,
    // Bounded by ASSIGNABLE_ROLES exactly as the approval path is: HR may create an
    // employee or an HR colleague, never an administrator.
    Permission.USER_CREATE,
    // Bounded: HR may grant EMPLOYEE or HR, never ADMIN, and may not change the level of
    // an account that already holds ADMIN. See ASSIGNABLE_ROLES.
    Permission.USER_MANAGE_ROLES,
    // Bounded the same way: HR may offboard an employee, not an HR or admin account.
    Permission.USER_DELETE,
    // Bounded more tightly still. Switching an account off is governed by `outranks`,
    // which requires a level strictly below the caller's -- so HR may disable an employee
    // but not a colleague at its own level, and no administrator may disable another.
    Permission.USER_MANAGE_STATUS,
    Permission.ATTENDANCE_BOARD,
    Permission.ATTENDANCE_READ_ANY,
    Permission.ATTENDANCE_CORRECT,
    Permission.LEAVE_READ_ANY,
    Permission.LEAVE_APPROVE,
    Permission.LEAVE_MANAGE_BALANCE,
    Permission.CONFIG_LEAVE_TYPES,
    Permission.CONFIG_HOLIDAYS,
    Permission.CONFIG_ATTENDANCE_POLICY,
    // HR runs internal communications: the broadcasts, the polls, and the shared calendar.
    Permission.ANNOUNCEMENT_MANAGE,
    Permission.POLL_MANAGE,
    Permission.EVENT_MANAGE,
    Permission.AUDIT_READ,
  ],
  // Employees can also see the workforce board, which the dashboard shows to everyone.
  // The board only, not `ATTENDANCE_READ_ANY`: "who is in right now" is a shared fact,
  // while "when did she arrive every day last month" is not.
  [Role.EMPLOYEE]: [...SELF_PERMISSIONS, Permission.ATTENDANCE_BOARD],
};

/**
 * Which access levels each role may grant.
 *
 * Separate from the capability that guards the endpoint, and both are needed. The
 * capability answers "may this person change access levels at all"; this answers "to
 * what" -- and only the second can express the rule the organisation actually wants,
 * which is that HR administers people up to its own level and no further.
 *
 * Listed most-privileged first, so a client can render the list in order without
 * re-sorting it and without deciding the order itself.
 *
 * An employee gets an empty list rather than being absent from the table: "may grant
 * nothing" is a real answer, and making it explicit means adding a role cannot
 * accidentally inherit somebody else's grants.
 */
const ASSIGNABLE_ROLES: Record<Role, readonly Role[]> = {
  [Role.ADMIN]: [Role.ADMIN, Role.HR, Role.EMPLOYEE],
  [Role.HR]: [Role.HR, Role.EMPLOYEE],
  [Role.EMPLOYEE]: [],
};

/** The access levels this role may hand out, most privileged first. */
export function assignableRoles(actor: Role): readonly Role[] {
  return ASSIGNABLE_ROLES[actor];
}

/**
 * Whether `actor` may put somebody at `role`.
 *
 * Changing an existing account asks this twice -- once for the new level and once for the
 * level the account already holds. The second call is the one that stops HR demoting an
 * administrator: HR cannot grant ADMIN, so it cannot take it away either, and an account
 * it may not create is an account it may not touch.
 */
export function canAssignRole(actor: Role, role: Role): boolean {
  return assignableRoles(actor).includes(role);
}

/**
 * Seniority, for the one rule that needs an ordering rather than a set.
 *
 * Everything else here asks "is this level in the set you may grant", which cannot express
 * "strictly below yours". Kept as explicit numbers rather than the index of some array so
 * that reordering a list somewhere cannot silently reshuffle authority.
 */
const ROLE_RANK: Record<Role, number> = {
  [Role.ADMIN]: 3,
  [Role.HR]: 2,
  [Role.EMPLOYEE]: 1,
};

/**
 * Whether `actor` sits strictly above `target` in seniority.
 *
 * The rule for switching an account off: an administrator may disable HR and employees,
 * HR may disable employees, and nobody may disable a peer -- so two administrators cannot
 * lock each other out, and HR cannot disable the colleague who would undo it.
 *
 * Deliberately stricter than {@link canAssignRole}, which allows acting at your own level
 * because granting HR to somebody is a normal part of HR's job. Turning off an account at
 * your own level is not: it is the move that wins an argument, and the two operations
 * should not share a bound just because they sit on the same screen.
 *
 * The cost is worth stating: a rogue administrator cannot be disabled by another
 * administrator directly. The path is to demote them first -- which peers *may* do -- and
 * then disable the account, which by then sits below.
 */
export function outranks(actor: Role, target: Role): boolean {
  return ROLE_RANK[actor] > ROLE_RANK[target];
}

export function permissionsForRole(role: Role): readonly Permission[] {
  return ROLE_PERMISSIONS[role];
}

export function roleHasPermission(role: Role, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role].includes(permission);
}

export function roleHasEveryPermission(role: Role, permissions: readonly Permission[]): boolean {
  return permissions.every((permission) => roleHasPermission(role, permission));
}
