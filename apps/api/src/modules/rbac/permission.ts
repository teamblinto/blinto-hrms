/**
 * The capability catalogue, re-exported from the shared contract.
 *
 * The strings themselves live in `@repo/types` so that the web client gates screens on the
 * same values the guard enforces and the permission editor lists them from one place. This
 * module keeps the import path every controller already uses, and adds the two questions the
 * server asks of an authenticated principal.
 */
import type { Permission } from '@repo/types';

// Both the value and the type of the same name, which `export { }` from a module carries
// together.
export { ALL_PERMISSIONS, Permission } from '@repo/types';

/** Anything carrying an effective permission list: the request user, or a resolved row. */
export interface PermissionHolder {
  permissions: readonly Permission[];
}

/**
 * Whether this principal may do this.
 *
 * Reads the effective list resolved at authentication -- the role's defaults with the
 * person's overrides applied -- rather than the role, which is the whole difference between
 * role-based and permission-based access: two people with the same role can answer
 * differently.
 */
export function hasPermission(holder: PermissionHolder, permission: Permission): boolean {
  return holder.permissions.includes(permission);
}

export function hasEveryPermission(
  holder: PermissionHolder,
  permissions: readonly Permission[],
): boolean {
  return permissions.every((permission) => hasPermission(holder, permission));
}
