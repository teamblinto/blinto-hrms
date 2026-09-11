import type { Permission } from '@repo/types';

import type { CurrentUser } from '@/data/types';

import { useCurrentUser } from './session-context';

/**
 * Whether the signed-in person holds a capability.
 *
 * The one question every gate in the client asks. It reads the list the server resolved --
 * role defaults with per-person overrides applied -- so a screen never has to know what a
 * role means, and an administrator's change shows up the next time the session is read.
 *
 * The server enforces everything this decides. A wrong answer here shows a control that
 * returns a refusal, or hides one the person could have used; it never lets anything through.
 */
export function can(user: Pick<CurrentUser, 'permissions'>, permission: Permission): boolean {
  return user.permissions.includes(permission);
}

/** Any of several: for a screen that more than one capability can open. */
export function canAny(
  user: Pick<CurrentUser, 'permissions'>,
  permissions: readonly Permission[],
): boolean {
  return permissions.some((permission) => can(user, permission));
}

/** `can` for the signed-in person, bound once per render. */
export function useCan(): (permission: Permission) => boolean {
  const user = useCurrentUser();

  return (permission) => can(user, permission);
}
