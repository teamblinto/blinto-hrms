import type {
  CreateAnnouncementRequest,
  MarkReadRequest,
  NotificationsResponse,
  OkResponse,
} from '@repo/types';
import { useMutation, useQuery, useQueryClient, type UseQueryResult } from '@tanstack/react-query';

import { NOTIFICATIONS_KEY } from '@/app/shell-data';
import { useToast } from '@/design/toast-context';
import { apiRequest, errorText } from '@/lib/api-client';

export const useInbox = (): UseQueryResult<NotificationsResponse> =>
  useQuery({
    queryKey: NOTIFICATIONS_KEY,
    queryFn: ({ signal }) => apiRequest<NotificationsResponse>('/notifications', { signal }),
    retry: false,
  });

/** Marks messages read or unread at once in the shared cache (the menu count follows), then saves. */
export function useMark() {
  const client = useQueryClient();
  const toast = useToast();

  return useMutation({
    mutationFn: ({ keys, read }: { keys: string[]; read: boolean }) =>
      apiRequest<OkResponse>('/notifications/read', {
        method: 'POST',
        body: { keys, read } satisfies MarkReadRequest,
      }),
    onMutate: ({ keys, read }) => {
      const chosen = new Set(keys);
      client.setQueryData<NotificationsResponse>(NOTIFICATIONS_KEY, (old) => {
        if (!old) return old;
        const items = old.items.map((n) => (chosen.has(n.key) ? { ...n, read } : n));
        return { ...old, items, unread: items.filter((n) => !n.read).length };
      });
    },
    onError: (cause) => {
      toast(errorText(cause));
    },
    onSettled: () => client.invalidateQueries({ queryKey: NOTIFICATIONS_KEY }),
  });
}

const useInboxMutation = <V>(fn: (v: V) => Promise<OkResponse>) => {
  const client = useQueryClient();

  return useMutation({
    mutationFn: fn,
    onSuccess: () => client.invalidateQueries({ queryKey: NOTIFICATIONS_KEY }),
  });
};

export const useAnnounce = () =>
  useInboxMutation((body: CreateAnnouncementRequest) =>
    apiRequest<OkResponse>('/announcements', { method: 'POST', body }),
  );

export const useDeleteAnnouncement = () =>
  useInboxMutation((id: string) =>
    apiRequest<OkResponse>(`/announcements/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  );
