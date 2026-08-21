import { createContext, use } from 'react';

import type { CurrentUser } from '@/data/types';

export interface SessionValue {
  user: CurrentUser | null;
  /** True while the initial `/auth/me` is in flight and it is not yet known. */
  isLoading: boolean;
  signIn: (email: string, password: string) => Promise<CurrentUser>;
  /**
   * Signs in with a Google identity token.
   *
   * Resolves to `null` when the account exists but nobody has approved it yet: no session
   * was created, so there is no user to return and the caller shows the waiting message.
   */
  signInWithGoogle: (idToken: string) => Promise<CurrentUser | null>;
  signOut: () => Promise<void>;
  changePassword: (currentPassword: string, newPassword: string) => Promise<void>;
  /**
   * Re-reads the signed-in user from the server.
   *
   * For a change made through an endpoint other than the session ones -- editing your own
   * name on the profile page, for instance. The name and avatar are rendered by the header,
   * the sidebar and every workforce list from this one cached copy, so refetching it is what
   * stops those disagreeing with the form that just saved.
   */
  reload: () => Promise<void>;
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
