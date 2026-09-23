import type { NotificationCategory } from '@repo/types';
import { useEffect, useRef } from 'react';

import { useMarkNotificationsRead, useNotificationCounts, useNotifications } from '@/data/queries';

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

/**
 * Retires the leave notifications that point at the requests a page is actually showing.
 *
 * `useClearSection` clears a whole category, which was right while one page stood for one
 * section. Leave now has three -- your own, the ones you decide, the ones you oversee -- and
 * clearing the category from any one of them retired the lot. Opening My Leaves marked every
 * notification about everybody else's leave as read *and seen*, so the bell badge and the
 * sidebar count for requests the reader had never looked at both disappeared on the way past:
 * six leave notifications delivered, none of them ever counted.
 *
 * So a page clears only what it put on screen, matched by the request each notification
 * names. Whatever it did not show stays unread, which is the whole point of the number.
 */
export function useClearLeaveNotifications(requestIds: readonly string[]): void {
  const notifications = useNotifications('LEAVE');
  const markRead = useMarkNotificationsRead();
  // What has already been sent, so the refetch that follows does not send it again.
  const cleared = useRef(new Set<string>());

  const items = notifications.data;
  // A string, because a fresh array on every render would re-run the effect forever.
  const shown = requestIds.join(' ');

  useEffect(() => {
    const onScreen = new Set(shown ? shown.split(' ') : []);
    const ids = (items ?? [])
      .filter(
        (item) =>
          item.readAt === null &&
          item.entityType === 'leave_request' &&
          item.entityId !== null &&
          onScreen.has(item.entityId) &&
          !cleared.current.has(item.id),
      )
      .map((item) => item.id);

    if (ids.length === 0) {
      return;
    }

    for (const id of ids) {
      cleared.current.add(id);
    }

    markRead.mutate({ ids });
  }, [items, shown, markRead]);
}
