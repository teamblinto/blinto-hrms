import { Navigate, Outlet, useLocation } from 'react-router-dom';

import type { Permission } from '@repo/types';

import { ChangePasswordGate } from '@/features/auth/change-password-gate';
import { canAny } from '@/features/auth/permissions';
import { useSession } from '@/features/auth/session-context';

import { ROUTES } from './navigation';

export interface RequireRoleProps {
  /**
   * Capabilities that open the routes underneath; holding any one of them is enough. Omit
   * to allow anyone signed in.
   *
   * Capabilities rather than roles, because the server decides access that way now and a
   * route gated on a role would turn away somebody an administrator had just let in.
   */
  requires?: readonly Permission[];
}

/** Redirects anonymous visitors to the login screen and sends the unpermitted home. */
export function RequireRole({ requires }: RequireRoleProps): React.JSX.Element {
  const { isLoading, user } = useSession();
  const location = useLocation();

  // Whether a session exists is only known once `/auth/me` answers. Redirecting before
  // then would bounce every full page load to the login screen.
  if (isLoading) {
    return (
      <div
        role="status"
        aria-label="Loading"
        className="flex min-h-screen items-center justify-center text-ink-300"
      >
        Loading…
      </div>
    );
  }

  if (!user) {
    return <Navigate to={ROUTES.login} replace state={{ from: location.pathname }} />;
  }

  // Nothing else is reachable while a temporary password is still in use.
  if (user.mustChangePassword) {
    return <ChangePasswordGate />;
  }

  if (requires && !canAny(user, requires)) {
    return <Navigate to={ROUTES.dashboard} replace />;
  }

  return <Outlet />;
}
