import type { OkResponse, SessionResponse } from '@repo/types';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { type PropsWithChildren, useCallback, useEffect, useMemo, useRef } from 'react';

import { ApiError, apiRequest, setSessionExpiredHandler } from '@/lib/api-client';
import { setClockBase } from '@/lib/clock';
import { queryKeys } from '@/lib/query-keys';
import { resetUserState } from '@/lib/user-scope';

import { AuthContext, type AuthValue } from './session-context';

/** The signed-in session, read from `/auth/me` (cookies are httpOnly). 401/403 = signed out. */
export function SessionProvider({ children }: PropsWithChildren): React.JSX.Element {
  const queryClient = useQueryClient();

  const { data, isLoading } = useQuery({
    queryKey: queryKeys.session,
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

  useEffect(() => {
    if (data) setClockBase(data.orgTimezone, data.serverNow);
  }, [data]);

  // Nothing typed or cached for one person may reach the next one in the same tab.
  const userId = data?.user.id ?? null;
  const shownFor = useRef(userId);
  useEffect(() => {
    if (shownFor.current !== null && shownFor.current !== userId) {
      queryClient.removeQueries({ predicate: (q) => q.queryKey[0] !== queryKeys.session[0] });
      resetUserState();
    }
    shownFor.current = userId;
  }, [queryClient, userId]);

  const adopt = useCallback(
    (session: SessionResponse) => {
      queryClient.setQueryData(queryKeys.session, session);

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
      // Not `clear()`: that drops the session query from under its observer, which then keeps
      // showing the signed-out person. Setting it to null lets the effect below wipe the rest.
      queryClient.setQueryData(queryKeys.session, null);
    }
  }, [queryClient]);

  const reload = useCallback(async () => {
    await queryClient.invalidateQueries({ queryKey: queryKeys.session });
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
      queryClient.setQueryData(queryKeys.session, null);
    });

    return () => {
      setSessionExpiredHandler(null);
    };
  }, [queryClient]);

  const value = useMemo<AuthValue>(
    () => ({
      session: data ?? null,
      isLoading,
      signIn,
      signInWithGoogle,
      signOut,
      changePassword,
      reload,
    }),
    [changePassword, data, isLoading, reload, signIn, signInWithGoogle, signOut],
  );

  return <AuthContext value={value}>{children}</AuthContext>;
}
