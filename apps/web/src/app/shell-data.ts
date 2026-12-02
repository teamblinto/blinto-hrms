import type { NavCounts, NotificationsResponse } from '@repo/types';
import { useQuery } from '@tanstack/react-query';

import { apiRequest } from '@/lib/api-client';
import { queryKeys } from '@/lib/query-keys';

const NO_COUNTS: NavCounts = { team: 0, teamattendance: 0 };

/** Sidebar and tab bar badges (`GET /nav-counts`); zeros while missing or failing. */
export function useNavCounts(): NavCounts {
  const { data } = useQuery({
    queryKey: queryKeys.navCounts,
    queryFn: ({ signal }) => apiRequest<NavCounts>('/nav-counts', { signal }),
    retry: false,
  });

  return data ?? NO_COUNTS;
}

/** Key of the `GET /notifications` query; the notifications panel shares it. */
export const NOTIFICATIONS_KEY = [...queryKeys.notifications, 'list'] as const;

/** Unread notifications, for the bell's red dot; 0 while missing or failing. */
export function useUnreadCount(): number {
  const { data } = useQuery({
    queryKey: NOTIFICATIONS_KEY,
    queryFn: ({ signal }) => apiRequest<NotificationsResponse>('/notifications', { signal }),
    retry: false,
  });

  return data?.unread ?? 0;
}
