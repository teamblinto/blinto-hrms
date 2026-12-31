import type { Actor } from '@repo/domain';
import type { FirstDayGate, IsoDate, IsoDateTime, SessionResponse, SessionUser } from '@repo/types';
import { createContext, use, useMemo } from 'react';

export interface AuthValue {
  session: SessionResponse | null;
  /** True while the first `/auth/me` is in flight. */
  isLoading: boolean;
  signIn: (email: string, password: string) => Promise<SessionUser>;
  signInWithGoogle: (credential: string) => Promise<SessionUser>;
  signOut: () => Promise<void>;
  changePassword: (currentPassword: string, newPassword: string) => Promise<void>;
  reload: () => Promise<void>;
}

export const AuthContext = createContext<AuthValue | null>(null);

/** Sign-in state and actions; the session is null while signed out. */
export function useAuth(): AuthValue {
  const value = use(AuthContext);
  if (!value) throw new Error('useAuth must be used inside <SessionProvider>');

  return value;
}

export interface Session {
  user: SessionUser;
  today: IsoDate;
  orgTimezone: string;
  serverNow: IsoDateTime;
  /** The one page a new employee can open now; null once the HRMS is open for them. */
  gate: FirstDayGate;
}

/**
 * The signed-in session, for anything inside the app shell (which only renders signed in).
 * `today` is the business date the server sent; `useToday()` from `lib/clock` ticks over at
 * midnight.
 */
export function useSession(): Session {
  const { session } = useAuth();
  if (!session) throw new Error('useSession must be used while signed in');

  return session;
}

/** The signed-in person as the `@repo/domain` policy functions take them. */
export function useActor(): Actor {
  const { user } = useSession();

  return useMemo(
    () => ({
      id: user.id,
      role: user.role,
      departmentId: user.departmentId,
      leadsDepartmentId: user.leadsDepartmentId,
      isSystemAccount: user.isSystemAccount,
    }),
    [user.id, user.role, user.departmentId, user.leadsDepartmentId, user.isSystemAccount],
  );
}
