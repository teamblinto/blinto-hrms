import { Navigate, Outlet, useLocation } from 'react-router-dom';

import type { Role } from '@/data/types';
import { useSession } from '@/features/auth/session-context';

import { ROUTES } from './navigation';

export interface RequireRoleProps {
  /** Omit to allow any signed-in role. */
  allow?: Role[];
}

/** Redirects anonymous visitors to the login screen and blocks role mismatches. */
export function RequireRole({ allow }: RequireRoleProps): React.JSX.Element {
  const { user } = useSession();
  const location = useLocation();

  if (!user) {
    return <Navigate to={ROUTES.login} replace state={{ from: location.pathname }} />;
  }

  if (allow && !allow.includes(user.role)) {
    return <Navigate to={ROUTES.dashboard} replace />;
  }

  return <Outlet />;
}
