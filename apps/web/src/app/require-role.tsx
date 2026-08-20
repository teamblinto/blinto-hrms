import { Navigate, Outlet, useLocation } from 'react-router-dom';

import type { Role } from '@/data/types';
import { ChangePasswordGate } from '@/features/auth/change-password-gate';
import { useSession } from '@/features/auth/session-context';

import { ROUTES } from './navigation';

export interface RequireRoleProps {
  /** Omit to allow any signed-in role. */
  allow?: Role[];
}

/** Redirects anonymous visitors to the login screen and blocks role mismatches. */
export function RequireRole({ allow }: RequireRoleProps): React.JSX.Element {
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

  if (allow && !allow.includes(user.role)) {
    return <Navigate to={ROUTES.dashboard} replace />;
  }

  return <Outlet />;
}
