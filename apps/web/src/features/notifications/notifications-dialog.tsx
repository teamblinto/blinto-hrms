import type {
  MarkReadRequest,
  NotificationItem,
  NotificationsResponse,
  OkResponse,
} from '@repo/types';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { Link } from 'react-router-dom';

import type { DialogRouteProps } from '@/app/dialog-url';
import { NOTIFICATIONS_KEY } from '@/app/shell-data';
import { Button } from '@/design/button';
import { DialogFrame } from '@/design/dialog';
import { Empty } from '@/design/empty';
import { Icon, type IconName } from '@/design/icons';
import { UTabs } from '@/design/utabs';
import { useToast } from '@/design/toast-context';
import { apiRequest, errorText } from '@/lib/api-client';

type Tab = '' | 'action' | 'info';

/** Marks keys read at once in the shared cache (the bell's dot follows), then saves them. */
function useMarkRead() {
  const client = useQueryClient();
  const toast = useToast();

  return useMutation({
    mutationFn: (keys: string[]) =>
      apiRequest<OkResponse>('/notifications/read', {
        method: 'POST',
        body: { keys } satisfies MarkReadRequest,
      }),
    onMutate: (keys) => {
      const read = new Set(keys);
      client.setQueryData<NotificationsResponse>(NOTIFICATIONS_KEY, (old) => {
        if (!old) return old;
        const items = old.items.map((n) => (read.has(n.key) ? { ...n, read: true } : n));
        return { ...old, items, unread: items.filter((n) => !n.read).length };
      });
    },
    onError: (cause) => {
      toast(errorText(cause));
    },
    onSettled: () => client.invalidateQueries({ queryKey: NOTIFICATIONS_KEY }),
  });
}

/** Newest first; "Today" and "Upcoming" on top. Ties keep the server's order (stable sort),
 * which already lists upcoming events by date (topbar.js `notes()`). */
const rank = (n: NotificationItem) =>
  n.when === 'Today' || n.when === 'Upcoming' ? Infinity : Date.parse(n.when) || 0;
const newestFirst = (items: NotificationItem[]): NotificationItem[] =>
  [...items].sort((a, b) => rank(b) - rank(a) || 0);

/** The notifications panel (topbar.js:26-29). */
export default function NotificationsDialog({ onClose }: DialogRouteProps): React.JSX.Element {
  const titleId = useId();
  const [tab, setTab] = useState<Tab>('');
  const { data } = useQuery({
    queryKey: NOTIFICATIONS_KEY,
    queryFn: ({ signal }) => apiRequest<NotificationsResponse>('/notifications', { signal }),
    retry: false,
  });
  const markRead = useMarkRead();
  const all = newestFirst(data?.items ?? []);
  const list = all.filter((n) => !tab || n.kind === tab);
  const act = all.filter((n) => n.kind === 'action').length;
  const read = (key: string) => () => {
    markRead.mutate([key]);
  };

  return (
    <DialogFrame onClose={onClose} className="dlg npop" backClassName="clear" labelledBy={titleId}>
      <header>
        <h2 id={titleId}>Notifications</h2>
        <button
          type="button"
          className="link"
          onClick={() => {
            if (all.length) markRead.mutate(all.map((n) => n.key));
          }}
        >
          Mark all as read
        </button>
        <button type="button" className="iconbtn sm" aria-label="Close" onClick={onClose}>
          <Icon name="close" />
        </button>
      </header>
      <UTabs<Tab>
        value={tab}
        onChange={setTab}
        options={[
          { value: '', label: 'All' },
          {
            value: 'action',
            label: <>Action {act ? <span className="count red">{act}</span> : null}</>,
          },
          { value: 'info', label: 'Information' },
        ]}
      />
      <div className="nlist">
        {list.length ? (
          list.map((n) => (
            <article key={n.key} className={n.read ? 'read' : undefined}>
              <span className={`tile ${n.kind}`}>
                <Icon name={n.icon as IconName} />
              </span>
              <div>
                <Link to={n.href} onClick={read(n.key)}>
                  <b>{n.title}</b>
                </Link>
                <p>{n.text}</p>
                <small>{n.when}</small>
                {n.cta ? (
                  <div>
                    <Button cls="sm pri" href={n.href} onClick={read(n.key)}>
                      {n.cta}
                    </Button>
                  </div>
                ) : null}
              </div>
            </article>
          ))
        ) : (
          <Empty>No notifications</Empty>
        )}
      </div>
    </DialogFrame>
  );
}
