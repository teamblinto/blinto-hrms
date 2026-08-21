import { useQuery, useQueryClient } from '@tanstack/react-query';
import { type PropsWithChildren, useCallback, useEffect, useMemo } from 'react';

import { authApi } from '@/data/api';
import { toCurrentUser } from '@/data/adapters';
import { ApiError, setSessionExpiredHandler } from '@/lib/api-client';

import { SessionContext, type SessionValue } from './session-context';

const SESSION_QUERY_KEY = ['session'] as const;

/**
 * The signed-in user, resolved from the API rather than from anything the browser holds.
 *
 * There is no token in JavaScript to inspect: the session lives in `httpOnly` cookies, so
 * the only way to know whether one exists is to ask. On boot the provider calls
 * `/auth/me` once; a 401 simply means signed out, which is why that case resolves to
 * `null` instead of surfacing an error.
 */
export function SessionProvider({ children }: PropsWithChildren): React.JSX.Element {
  const queryClient = useQueryClient();

  const { data, isLoading } = useQuery({
    queryKey: SESSION_QUERY_KEY,
    queryFn: async ({ signal }) => {
      try {
        return toCurrentUser(await authApi.me(signal));
      } catch (error) {
        if (error instanceof ApiError && (error.status === 401 || error.status === 403)) {
          return null;
        }

        throw error;
      }
    },
    // An expired session is a normal state, not a transient failure worth retrying.
    retry: false,
    staleTime: Number.POSITIVE_INFINITY,
  });

  const signIn = useCallback(
    async (email: string, password: string) => {
      const session = await authApi.login(email, password);
      const user = toCurrentUser(session.user);

      queryClient.setQueryData(SESSION_QUERY_KEY, user);

      return user;
    },
    [queryClient],
  );

  const signInWithGoogle = useCallback(
    async (idToken: string) => {
      const result = await authApi.google(idToken);

      // A pending account is answered with a status and no cookies, so there is nothing to
      // put in the cache -- returning null keeps that distinction in the type rather than
      // in a convention the caller has to remember.
      if ('status' in result) {
        return null;
      }

      const user = toCurrentUser(result.user);
      queryClient.setQueryData(SESSION_QUERY_KEY, user);

      return user;
    },
    [queryClient],
  );

  const signOut = useCallback(async () => {
    try {
      await authApi.logout();
    } finally {
      // Signing out must clear the cache even if the call failed, so that no screen keeps
      // rendering the previous user's data.
      queryClient.setQueryData(SESSION_QUERY_KEY, null);
      queryClient.clear();
    }
  }, [queryClient]);

  const changePassword = useCallback(
    async (currentPassword: string, newPassword: string) => {
      const session = await authApi.changePassword(currentPassword, newPassword);
      queryClient.setQueryData(SESSION_QUERY_KEY, toCurrentUser(session.user));
    },
    [queryClient],
  );

  const reload = useCallback(async () => {
    // Refetched rather than patched from a response body: the caller may have changed one
    // field, but `/auth/me` is the single definition of what the session looks like.
    await queryClient.invalidateQueries({ queryKey: SESSION_QUERY_KEY });
  }, [queryClient]);

  // The client signals here when a refresh has failed, so a session that expires while
  // the tab is idle returns the user to the login screen instead of leaving dead views.
  useEffect(() => {
    setSessionExpiredHandler(() => {
      queryClient.setQueryData(SESSION_QUERY_KEY, null);
    });

    return () => {
      setSessionExpiredHandler(null);
    };
  }, [queryClient]);

  const value = useMemo<SessionValue>(
    () => ({
      user: data ?? null,
      isLoading,
      signIn,
      signInWithGoogle,
      signOut,
      changePassword,
      reload,
    }),
    [changePassword, data, isLoading, reload, signIn, signInWithGoogle, signOut],
  );

  return <SessionContext value={value}>{children}</SessionContext>;
}
