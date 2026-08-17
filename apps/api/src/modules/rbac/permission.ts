/**
 * Fine-grained capabilities checked by {@link PermissionsGuard}.
 *
 * Controllers depend on permissions rather than roles so that adding a role, or moving a
 * capability between roles, never requires touching an endpoint. Values are namespaced
 * strings to keep audit logs readable.
 */
export const Permission = {
  /** Read your own profile. Held by every role. */
  USER_READ_SELF: 'user:read:self',
  /** Read any user's profile. */
  USER_READ_ANY: 'user:read:any',
  /** List and page through users. */
  USER_LIST: 'user:list',
  /** Change another user's profile fields. */
  USER_UPDATE_ANY: 'user:update:any',
  /** Promote or demote a user. */
  USER_MANAGE_ROLES: 'user:manage:roles',
  /** Suspend or reactivate an account. */
  USER_MANAGE_STATUS: 'user:manage:status',
  /** Force-logout another user's sessions. */
  SESSION_REVOKE_ANY: 'session:revoke:any',
} as const;

export type Permission = (typeof Permission)[keyof typeof Permission];

export const ALL_PERMISSIONS: readonly Permission[] = Object.values(Permission);
