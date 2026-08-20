import type { NotificationCategory } from '@repo/types';
import { useEffect, useRef } from 'react';

import { useMarkNotificationsRead, useNotificationCounts } from '@/data/queries';

/**
 * Clears a section's sidebar count when its page is opened.
 *
 * The number beside a nav item claims there is something in there worth looking at, so
 * looking is what should retire it. It fires only when the count is non-zero and only
 * once per visit -- the ref guard matters because marking read invalidates the counts,
 * which re-renders this hook, which would otherwise fire again.
 */
export function useClearSection(category: NotificationCategory): void {
  const counts = useNotificationCounts();
  const markRead = useMarkNotificationsRead();
  const cleared = useRef(false);

  const unread = counts.data?.byCategory[category] ?? 0;

  useEffect(() => {
    if (unread > 0 && !cleared.current) {
      cleared.current = true;
      markRead.mutate({ category });
    }
  }, [unread, category, markRead]);
}
