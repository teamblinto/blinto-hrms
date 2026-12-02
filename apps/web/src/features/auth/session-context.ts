import type { SessionResponse, SessionUser } from '@repo/types';
import { createContext, use } from 'react';

export interface SessionValue {
  session: SessionResponse | null;
  user: SessionUser | null;
  /** True while the initial `/auth/me` is in flight. */
  isLoading: boolean;
  signIn: (email: string, password: string) => Promise<SessionUser>;
  signInWithGoogle: (credential: string) => Promise<SessionUser>;
  signOut: () => Promise<void>;
  changePassword: (currentPassword: string, newPassword: string) => Promise<void>;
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
