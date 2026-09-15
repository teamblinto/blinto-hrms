import type { Role as WireRole } from '@repo/types';
import { effectivePermissions, ROLE_DEFAULT_PERMISSIONS } from '@repo/types';

import type { UserPermissionOverrideEntity } from '../../database/entities/user-permission-override.entity';
import { Role } from '../../database/enums';
import type { Permission } from './permission';

/**
 * Fails to compile if the persisted role enum and the published wire contract drift
 * apart, which is the one way these two definitions could silently disagree.
 */
type AssertAssignable<TSource extends TTarget, TTarget> = TSource;
export type _RolesInSync = [AssertAssignable<Role, WireRole>, AssertAssignable<WireRole, Role>];

/**
 * What each role holds before anybody adjusts it.
 *
 * The bundles themselves are defined in `@repo/types`, beside the catalogue, so the client
 * can show "default for this role" without a second copy of the list. A role is the starting
 * point for an account, not the last word: per-person overrides in `user_permission_overrides`
 * are applied on top by {@link effectivePermissionsFor}, and that resolved list -- never the
 * role -- is what the guards read.
 */
export const ROLE_PERMISSIONS: Record<Role, readonly Permission[]> = ROLE_DEFAULT_PERMISSIONS;

/** A loaded user row with its overrides beside it, which is all resolution needs. */
export interface ResolvableUser {
  role: Role;
  permissionOverrides?: readonly Pick<UserPermissionOverrideEntity, 'permission' | 'granted'>[];
  /**
   * The teams this person leads -- at most one, by the unique index on the team.
   *
   * Optional for the same reason the overrides are: not every path that loads a user asks for
   * the relation, and an absent one has to mean "leads nothing" rather than crash. The two
   * paths that decide access load it explicitly.
   */
  ledTeams?: readonly { id: string; isActive: boolean }[];
}

/**
 * The permissions a person actually holds: role defaults, their overrides, then the
 * capabilities the organisation chart implies.
 *
 * The overrides are optional on the type because not every path that loads a user asks for
 * the relation, and a missing relation must mean "on the defaults" rather than a crash. The
 * two paths that decide access -- the request guard and the Telegram bot's group binding --
 * both load it explicitly.
 *
 * Leading a live team adds `leave:approve:team`, which is why it is resolved here rather than
 * stored: appointing somebody is the single act that gives them an approval queue, and
 * switching their team off or replacing them takes it away on their next request. An override
 * row would have to be written and cleaned up alongside, and the day the two disagreed the
 * queue would outlive the appointment.
 */
export function effectivePermissionsFor(user: ResolvableUser): Permission[] {
  return effectivePermissions(user.role, user.permissionOverrides ?? [], {
    leadsTeam: (user.ledTeams ?? []).some((team) => team.isActive),
  });
}

/**
 * Which access levels each role may grant.
 *
 * Separate from the capability that guards the endpoint, and both are needed. The
 * capability answers "may this person change access levels at all"; this answers "to
 * what" -- and only the second can express the rule the organisation actually wants,
 * which is that nobody administers people above their own level.
 *
 * Listed most-privileged first, so a client can render the list in order without
 * re-sorting it and without deciding the order itself.
 *
 * An employee may grant their own level and nothing else. That is the same rule HR has,
 * stated for one level rather than two, and it is what gives the "change access levels"
 * switch a meaning when an administrator hands it to an employee: without it the capability
 * would be granted and the bound would still refuse everything.
 */
const ASSIGNABLE_ROLES: Record<Role, readonly Role[]> = {
  [Role.ADMIN]: [Role.ADMIN, Role.HR, Role.EMPLOYEE],
  [Role.HR]: [Role.HR, Role.EMPLOYEE],
  [Role.EMPLOYEE]: [Role.EMPLOYEE],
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

/** The role's defaults alone, before any override. */
export function permissionsForRole(role: Role): readonly Permission[] {
  return ROLE_PERMISSIONS[role];
}

export function roleHasPermission(role: Role, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role].includes(permission);
}

export function roleHasEveryPermission(role: Role, permissions: readonly Permission[]): boolean {
  return permissions.every((permission) => roleHasPermission(role, permission));
}
