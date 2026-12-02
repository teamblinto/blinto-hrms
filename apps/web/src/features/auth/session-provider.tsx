import type { OkResponse, SessionResponse } from '@repo/types';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { type PropsWithChildren, useCallback, useEffect, useMemo } from 'react';

import { ApiError, apiRequest, setSessionExpiredHandler } from '@/lib/api-client';

import { SessionContext, type SessionValue } from './session-context';

const SESSION_QUERY_KEY = ['session'] as const;

/** The signed-in session, read from `/auth/me` (cookies are httpOnly). 401/403 = signed out. */
export function SessionProvider({ children }: PropsWithChildren): React.JSX.Element {
  const queryClient = useQueryClient();

  const { data, isLoading } = useQuery({
    queryKey: SESSION_QUERY_KEY,
    queryFn: async ({ signal }) => {
      try {
        return await apiRequest<SessionResponse>('/auth/me', { signal });
      } catch (error) {
        if (error instanceof ApiError && (error.status === 401 || error.status === 403)) {
          return null;
        }

        throw error;
      }
    },
    retry: false,
    staleTime: Number.POSITIVE_INFINITY,
  });

  const adopt = useCallback(
    (session: SessionResponse) => {
      queryClient.setQueryData(SESSION_QUERY_KEY, session);

      return session.user;
    },
    [queryClient],
  );

  const signIn = useCallback(
    async (email: string, password: string) =>
      adopt(
        await apiRequest<SessionResponse>('/auth/login', {
          method: 'POST',
          body: { email, password },
        }),
      ),
    [adopt],
  );

  const signInWithGoogle = useCallback(
    async (credential: string) =>
      adopt(
        await apiRequest<SessionResponse>('/auth/google', {
          method: 'POST',
          body: { credential },
        }),
      ),
    [adopt],
  );

  const signOut = useCallback(async () => {
    try {
      await apiRequest<OkResponse>('/auth/logout', { method: 'POST' });
    } finally {
      queryClient.setQueryData(SESSION_QUERY_KEY, null);
      queryClient.clear();
    }
  }, [queryClient]);

  const reload = useCallback(async () => {
    await queryClient.invalidateQueries({ queryKey: SESSION_QUERY_KEY });
  }, [queryClient]);

  const changePassword = useCallback(
    async (currentPassword: string, newPassword: string) => {
      await apiRequest<OkResponse>('/auth/change-password', {
        method: 'POST',
        body: { currentPassword, newPassword },
      });
      await reload();
    },
    [reload],
  );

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
      session: data ?? null,
      user: data?.user ?? null,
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
