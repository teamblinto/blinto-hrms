import { type PropsWithChildren, useCallback, useMemo, useState } from 'react';

import { USERS } from '@/data/fixtures';
import type { CurrentUser, Role } from '@/data/types';

import { SessionContext, type SessionValue } from './session-context';

const STORAGE_KEY = 'blinto.session.role';

function readStoredRole(): Role | null {
  const stored = globalThis.localStorage?.getItem(STORAGE_KEY);

  return stored === 'employee' || stored === 'hr' || stored === 'admin' ? stored : null;
}

/**
 * Front-end-only session. The design ships three role variants of every screen,
 * so the demo lets the sign-in form pick which one to render.
 */
export function SessionProvider({ children }: PropsWithChildren): React.JSX.Element {
  const [role, setRole] = useState<Role | null>(readStoredRole);

  const signIn = useCallback((next: Role) => {
    globalThis.localStorage?.setItem(STORAGE_KEY, next);
    setRole(next);
  }, []);

  const signOut = useCallback(() => {
    globalThis.localStorage?.removeItem(STORAGE_KEY);
    setRole(null);
  }, []);

  const value = useMemo<SessionValue>(() => {
    const user: CurrentUser | null = role ? USERS[role] : null;

    return { signIn, signOut, user };
  }, [role, signIn, signOut]);

  return <SessionContext value={value}>{children}</SessionContext>;
}
