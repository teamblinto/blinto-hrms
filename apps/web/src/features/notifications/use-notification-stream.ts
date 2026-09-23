import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';

import { API_BASE_URL } from '@/lib/api-client';
import { queryKeys } from '@/data/queries';

/**
 * Whether a pushed notification is about leave.
 *
 * Read defensively: the payload is JSON on the wire and a malformed frame must not take the
 * stream down over a sidebar badge.
 */
function isLeave(event: MessageEvent<unknown>): boolean {
  if (typeof event.data !== 'string') {
    return false;
  }

  try {
    return (JSON.parse(event.data) as { category?: string }).category === 'LEAVE';
  } catch {
    return false;
  }
}

/** How long to wait before re-opening a dropped stream, and the ceiling for backoff. */
const RETRY_BASE_MS = 1_000;
const RETRY_MAX_MS = 30_000;

/**
 * Keeps one live connection open for notifications and presence.
 *
 * Server-sent rather than a WebSocket because nothing here needs the browser to talk
 * back: marking a notification read is an ordinary request. That leaves one HTTP endpoint
 * the session cookie already authenticates, with the browser handling the socket.
 *
 * The awkward part is that the access token expires long before a stream would naturally
 * close. `EventSource` cannot read the status of a failed connection, so a 401 looks
 * exactly like a network drop -- and reconnecting straight into an expired token would
 * spin. The backoff below is what turns that into a slow retry rather than a hot loop,
 * and any successful request elsewhere in the app refreshes the cookie that lets the next
 * attempt through.
 */
export function useNotificationStream(enabled: boolean): void {
  const queryClient = useQueryClient();

  useEffect(() => {
    // Absent in jsdom, and in any environment without the API. The app must still render
    // without a live stream -- the counts poll on their own, so the only thing lost is
    // instant delivery.
    if (!enabled || typeof EventSource === 'undefined') {
      return;
    }

    let source: EventSource | null = null;
    let retryDelay = RETRY_BASE_MS;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    let closed = false;

    const invalidate = (): void => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.notifications });
    };

    const connect = (): void => {
      if (closed) {
        return;
      }

      // `withCredentials` is what sends the session cookie: the API is on a different
      // origin in development, so without it the stream would arrive unauthenticated.
      source = new EventSource(`${API_BASE_URL}/notifications/stream`, {
        withCredentials: true,
      });

      source.addEventListener('open', () => {
        retryDelay = RETRY_BASE_MS;
      });

      source.addEventListener('notification', (event) => {
        // Refetched rather than pushed into the cache: the badge, the list, and the
        // sidebar counts all move together, and one request keeps them consistent.
        invalidate();

        /*
         * A leave notification also moves the approval queue, and the queue is what the
         * count beside Employee Leaves is drawn from. Without this the badge would not
         * appear until something else happened to refetch it, which on a tab left open is
         * exactly when somebody is waiting.
         */
        if (isLeave(event)) {
          void queryClient.invalidateQueries({ queryKey: queryKeys.leave });
        }
      });

      source.addEventListener('presence', () => {
        // Presence is never stored, so there is nothing to merge -- the board simply
        // re-reads who is currently in.
        void queryClient.invalidateQueries({ queryKey: queryKeys.attendance });
        void queryClient.invalidateQueries({ queryKey: queryKeys.dashboard });
      });

      source.addEventListener('error', () => {
        source?.close();
        source = null;

        if (closed) {
          return;
        }

        retryTimer = setTimeout(connect, retryDelay);
        retryDelay = Math.min(retryDelay * 2, RETRY_MAX_MS);
      });
    };

    connect();

    return () => {
      closed = true;
      clearTimeout(retryTimer);
      source?.close();
    };
  }, [enabled, queryClient]);
}
