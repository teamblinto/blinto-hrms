import type { NavCounts, NotificationsResponse } from '@repo/types';
import { useQuery } from '@tanstack/react-query';

import { apiRequest } from '@/lib/api-client';
import { queryKeys } from '@/lib/query-keys';

const NO_COUNTS: NavCounts = { team: 0, teamattendance: 0, onboarding: 0 };

/** Sidebar and tab bar badges (`GET /nav-counts`); zeros while missing, failing or `off`. */
export function useNavCounts(off = false): NavCounts {
  const { data } = useQuery({
    enabled: !off,
    queryKey: queryKeys.navCounts,
    queryFn: ({ signal }) => apiRequest<NavCounts>('/nav-counts', { signal }),
    retry: false,
  });

  return data ?? NO_COUNTS;
}

/** Key of the `GET /notifications` query; the Inbox shares it. */
export const NOTIFICATIONS_KEY = [...queryKeys.notifications, 'list'] as const;

/** Unread Inbox messages, for the menu count; 0 while missing, failing or `off`. */
export function useUnreadCount(off = false): number {
  const { data } = useQuery({
    enabled: !off,
    queryKey: NOTIFICATIONS_KEY,
    queryFn: ({ signal }) => apiRequest<NotificationsResponse>('/notifications', { signal }),
    retry: false,
  });

  return data?.unread ?? 0;
}
