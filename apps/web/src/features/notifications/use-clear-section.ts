import type { NotificationCategory } from '@repo/types';
import { useEffect, useRef } from 'react';

import { useMarkNotificationsRead, useNotificationCounts } from '@/data/queries';

/**
 * Clears a section's backlog once, when its page is opened.
 *
 * The number beside a nav item claims there is something in there worth looking at, so
 * looking is what should retire it.
 *
 * "Once, on opening" is the whole of the logic, and getting that wrong caused a real bug.
 * An earlier version fired whenever the unread count went above zero, guarded only against
 * repeating after it had cleared something. On a page that opened with nothing unread the
 * guard never engaged, so a notification arriving *while the page sat open* was marked read
 * the instant it landed -- and because marking read also marks seen, the bell badge never
 * appeared at all. Someone applied for leave, HR was already looking at Team Operations, and
 * the notification was silently retired before it could be counted.
 *
 * So the attempt is spent as soon as the counts are known, whether or not there was anything
 * to clear. Whatever arrives afterwards is news the badge is entitled to announce, even to
 * somebody sitting on the page it belongs to: they still have to notice it, and the page will
 * not have redrawn itself to make the new item obvious.
 */
export function useClearSection(category: NotificationCategory): void {
  const counts = useNotificationCounts();
  const markRead = useMarkNotificationsRead();
  const attempted = useRef(false);

  // A fresh mount is a fresh visit, so navigating away and back clears the new backlog.
  const loaded = counts.isSuccess;
  const unread = counts.data?.byCategory[category] ?? 0;

  useEffect(() => {
    if (!loaded || attempted.current) {
      return;
    }

    // Spent before the count is even looked at. This is the line that stops a later arrival
    // from being swallowed.
    attempted.current = true;

    if (unread > 0) {
      markRead.mutate({ category });
    }
  }, [loaded, unread, category, markRead]);
}
