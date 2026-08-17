import { createContext, use } from 'react';

import type { CurrentUser, Role } from '@/data/types';

export interface SessionValue {
  user: CurrentUser | null;
  signIn: (role: Role) => void;
  signOut: () => void;
}

export const SessionContext = createContext<SessionValue | null>(null);

export function useSession(): SessionValue {
  const value = use(SessionContext);

  if (!value) {
    throw new Error('useSession must be used inside <SessionProvider>');
  }

  return value;
}

/** Convenience accessor for screens that are only reachable when signed in. */
export function useCurrentUser(): CurrentUser {
  const { user } = useSession();

  if (!user) {
    throw new Error('useCurrentUser must be used inside an authenticated route');
  }

  return user;
}
