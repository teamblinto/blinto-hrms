import type { Notification, NotificationCategory } from '@repo/types';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';

import bellIcon from '@/assets/icons/bell.svg';
import { ROUTES } from '@/app/navigation';
import { IconButton } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import {
  useMarkNotificationsRead,
  useMarkNotificationsSeen,
  useNotificationCounts,
  useNotifications,
} from '@/data/queries';
import { cn } from '@/lib/cn';
import { isEnumToken } from '@/lib/labels';

import { EnumBadge } from '@/components/ui/enum-badge';

import { CategoryIcon } from './category-icon';

/** Tabs across the top of the panel. Attendance is the noisy one, so it can be stepped past. */
const FILTERS: { label: string; value: NotificationCategory | 'all' }[] = [
  { label: 'All', value: 'all' },
  { label: 'Leave', value: 'LEAVE' },
  { label: 'News', value: 'ANNOUNCEMENT' },
  { label: 'Calendar', value: 'CALENDAR' },
  { label: 'Attendance', value: 'ATTENDANCE' },
];

/** Where clicking a notification should take you. */
const ROUTE_BY_CATEGORY: Record<NotificationCategory, string> = {
  ANNOUNCEMENT: ROUTES.announcements,
  ATTENDANCE: ROUTES.attendance,
  CALENDAR: ROUTES.calendar,
  LEAVE: ROUTES.leaves,
  WORKFORCE: ROUTES.workforce,
};

/** "just now", "12m", "3h", "5d" — short enough to sit beside a title. */
function relativeTime(iso: string): string {
  const seconds = Math.round((Date.now() - new Date(iso).getTime()) / 1000);

  if (seconds < 60) return 'just now';
  if (seconds < 3600) return `${String(Math.floor(seconds / 60))}m`;
  if (seconds < 86_400) return `${String(Math.floor(seconds / 3600))}h`;

  return `${String(Math.floor(seconds / 86_400))}d`;
}

/**
 * Which day-group a notification belongs to.
 *
 * Compared as local calendar dates rather than by elapsed hours: something from 11pm last
 * night belongs under "Yesterday" even though it is only two hours old, which is how a
 * person reads a list like this. Anything older gets a real date, because past a couple of
 * days "6d" stops meaning anything.
 */
function dayGroup(iso: string): string {
  const then = new Date(iso);
  const midnight = new Date();
  midnight.setHours(0, 0, 0, 0);

  if (then.getTime() >= midnight.getTime()) return 'Today';
  if (then.getTime() >= midnight.getTime() - 86_400_000) return 'Yesterday';

  return then.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

/**
 * Runs of notifications under their day heading.
 *
 * Consecutive runs rather than a lookup keyed by day, which keeps the server's ordering
 * intact: the list is already newest-first, so walking it in order produces the headings in
 * the right sequence without sorting anything again.
 */
function groupByDay(items: Notification[]): { label: string; items: Notification[] }[] {
  const groups: { label: string; items: Notification[] }[] = [];

  for (const item of items) {
    const label = dayGroup(item.createdAt);
    const last = groups.at(-1);

    if (last?.label === label) {
      last.items.push(item);
    } else {
      groups.push({ label, items: [item] });
    }
  }

  return groups;
}

export function NotificationBell(): React.JSX.Element {
  const navigate = useNavigate();
  const panelRef = useRef<HTMLDivElement>(null);

  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState<NotificationCategory | 'all'>('all');

  const counts = useNotificationCounts();
  const notifications = useNotifications(filter === 'all' ? undefined : filter);
  const markSeen = useMarkNotificationsSeen();
  const markRead = useMarkNotificationsRead();

  const badge = counts.data?.unseen ?? 0;
  const unread = counts.data?.unread ?? 0;
  // Memoised on the query result rather than on a fallback array: `?? []` produces a fresh
  // array on every render, which would defeat the memo entirely.
  const items = notifications.data;
  const groups = useMemo(() => groupByDay(items ?? []), [items]);
  const visible = items ?? [];

  // Closing on an outside click or Escape, which is what a dropdown has to do to feel
  // like part of the page rather than something stuck to it.
  useEffect(() => {
    if (!open) {
      return;
    }

    const onPointerDown = (event: MouseEvent): void => {
      if (!panelRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') setOpen(false);
    };

    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);

    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  function togglePanel(): void {
    const next = !open;
    setOpen(next);

    // Opening clears the badge but not the highlights: you have been told there is
    // something there, which is a different thing from having dealt with it.
    if (next && badge > 0) {
      markSeen.mutate();
    }
  }

  function openNotification(notification: Notification): void {
    if (!notification.readAt) {
      markRead.mutate({ ids: [notification.id] });
    }

    setOpen(false);
    void navigate(ROUTE_BY_CATEGORY[notification.category]);
  }

  return (
    <div ref={panelRef} className="relative">
      <IconButton
        label={badge > 0 ? `Notifications, ${String(badge)} new` : 'Notifications'}
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={togglePanel}
        // Held in the hover state while the panel is open, so the bell reads as the thing
        // the panel belongs to rather than as an unrelated control behind it.
        className={cn(open && 'bg-brand-50 text-brand-600')}
      >
        <span className="relative block">
          <Icon src={bellIcon} size={16} />
          {badge > 0 ? (
            <span
              aria-hidden="true"
              // A white ring separates the badge from the bell it overlaps, which is what
              // keeps a two-digit count legible rather than smudged into the icon.
              className="animate-scale-in absolute -top-1.5 -right-2 flex h-4 min-w-4 items-center justify-center rounded-full bg-danger-500 px-1 text-[10px] font-bold text-white ring-2 ring-white"
            >
              {badge > 9 ? '9+' : badge}
            </span>
          ) : null}
        </span>
      </IconButton>

      {open ? (
        <div
          role="dialog"
          aria-label="Notifications"
          /*
            The panel deliberately overlaps whatever is beneath it: it is a transient surface,
            so pushing the page down would reflow the screen on every open.

            Shifted right of the bell on a phone, and that is not cosmetic. The panel is
            anchored to the bell, but the bell is not the last thing in the top bar -- the
            avatar sits to its right. Aligning the panel's right edge with the bell's therefore
            left it inset by the avatar, and a panel as wide as the viewport-minus-gutters then
            hung about forty pixels off the left of the screen. The offset is exactly that
            avatar plus its gap, so the panel lines up with the top bar instead.

            From sm up there is room for the full 400px under the bell and no shift is needed.
          */
          className="animate-slide-up absolute -right-10 z-50 mt-3 flex max-h-[min(70vh,32rem)] w-[calc(100vw-3.5rem)] flex-col overflow-hidden rounded-2xl border border-line-200 bg-white shadow-float sm:right-0 sm:w-[min(400px,calc(100vw-2rem))]"
        >
          <header className="flex items-center justify-between gap-3 border-b border-line-200 px-4 py-3">
            <div className="flex items-center gap-2">
              <h2 className="font-display text-base font-bold tracking-tight text-ink-900">
                Notifications
              </h2>
              {unread > 0 ? (
                <span className="rounded-full bg-brand-50 px-2 py-0.5 text-xs font-bold text-brand-600 tabular-nums ring-1 ring-brand-100">
                  {unread}
                </span>
              ) : null}
            </div>
            {unread > 0 ? (
              <button
                type="button"
                className="rounded-lg px-2 py-1 text-xs font-semibold text-brand-500 transition-colors duration-150 hover:bg-brand-50 hover:text-brand-600"
                onClick={() => {
                  markRead.mutate(
                    filter === 'all'
                      ? { ids: visible.map((item) => item.id) }
                      : { category: filter },
                  );
                }}
              >
                Mark all read
              </button>
            ) : null}
          </header>

          {/*
            A segmented control rather than loose pills: seating the tabs in a tinted track
            makes them read as one choice with five options, which is what they are.
          */}
          <div className="border-b border-line-200 px-3 py-2.5">
            <div className="scrollbar-thin flex gap-0.5 overflow-x-auto rounded-xl bg-surface-subtle p-1">
              {FILTERS.map((entry) => {
                const tabUnread =
                  entry.value === 'all' ? unread : (counts.data?.byCategory[entry.value] ?? 0);
                const active = filter === entry.value;

                return (
                  <button
                    key={entry.value}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setFilter(entry.value)}
                    className={cn(
                      'flex shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold',
                      'transition-all duration-200 ease-out',
                      active
                        ? 'bg-white text-ink-900 shadow-card'
                        : 'text-ink-500 hover:text-ink-800',
                    )}
                  >
                    {entry.label}
                    {tabUnread > 0 ? (
                      <span
                        className={cn(
                          'rounded-full px-1.5 text-[10px] font-bold tabular-nums',
                          active ? 'bg-brand-500 text-white' : 'bg-line-200 text-ink-600',
                        )}
                      >
                        {tabUnread > 9 ? '9+' : tabUnread}
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="scrollbar-thin flex-1 overflow-y-auto">
            {notifications.isPending ? (
              <PanelSkeleton />
            ) : visible.length === 0 ? (
              <EmptyState filter={filter} />
            ) : (
              groups.map((group) => (
                <section key={group.label}>
                  {/*
                    Sticky day headings, so scrolling three days back never leaves you
                    wondering which day you are looking at.
                  */}
                  <h3 className="sticky top-0 z-10 border-b border-line-200 bg-surface-muted/95 px-4 py-1.5 text-[10px] font-bold tracking-wider text-ink-400 uppercase backdrop-blur-sm">
                    {group.label}
                  </h3>
                  <ul>
                    {group.items.map((notification) => (
                      <li key={notification.id}>
                        <NotificationRow
                          notification={notification}
                          onOpen={() => {
                            openNotification(notification);
                          }}
                        />
                      </li>
                    ))}
                  </ul>
                </section>
              ))
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}

function NotificationRow({
  notification,
  onOpen,
}: {
  notification: Notification;
  onOpen: () => void;
}): React.JSX.Element {
  const isUnread = !notification.readAt;

  return (
    <button
      type="button"
      onClick={onOpen}
      className={cn(
        'group relative flex w-full items-start gap-3 border-b border-line-200 px-4 py-3 text-left',
        'transition-colors duration-150 last:border-b-0',
        // Unread is tinted *and* carries a brand rule down its left edge. The tint alone is
        // a 6% wash that disappears on a dim laptop screen, while the rule survives any
        // display and any colour-vision deficiency.
        isUnread
          ? 'bg-brand-50/50 before:absolute before:inset-y-0 before:left-0 before:w-0.75 before:bg-brand-500 hover:bg-brand-50'
          : 'bg-white hover:bg-surface-subtle',
      )}
    >
      <CategoryIcon category={notification.category} />

      <span className="min-w-0 flex-1">
        <span className="flex items-start justify-between gap-2">
          <span
            className={cn(
              'text-sm leading-snug',
              isUnread ? 'font-semibold text-ink-900' : 'font-medium text-ink-700',
            )}
          >
            {notification.title}
          </span>
          <span className="mt-0.5 shrink-0 text-[11px] font-medium text-ink-400 tabular-nums">
            {relativeTime(notification.createdAt)}
          </span>
        </span>

        {notification.body ? (
          isEnumToken(notification.body) ? (
            // A pill, in the colour the status means: the same `LATE` that is amber in the
            // attendance table is amber here, because a reader should not have to learn a
            // second vocabulary for the same value in a different place.
            <span className="mt-1.5 block">
              <EnumBadge value={notification.body} className="px-2 py-0.5 text-[11px]" />
            </span>
          ) : (
            // Clamped to two lines: an announcement body can run long, and a row that grows
            // to six lines destroys the scannability the whole panel depends on.
            <span className="mt-0.5 line-clamp-2 block text-xs leading-relaxed text-ink-500">
              {notification.body}
            </span>
          )
        ) : null}
      </span>

      {/* An unread marker on the right as well: the eye lands here after reading the time. */}
      {isUnread ? (
        <span aria-hidden="true" className="mt-1.5 size-2 shrink-0 rounded-full bg-brand-500" />
      ) : null}
    </button>
  );
}

/**
 * Placeholder rows while the first fetch is in flight.
 *
 * Shaped like the content that replaces them, so opening the bell does not visibly jump
 * from a centred word to a list. `animate-pulse` is the only looping animation in the
 * interface, and it earns the exception by saying "still working" without a spinner.
 */
function PanelSkeleton(): React.JSX.Element {
  return (
    <ul aria-hidden="true" className="animate-pulse">
      {[0, 1, 2, 3].map((row) => (
        <li key={row} className="flex items-start gap-3 border-b border-line-200 px-4 py-3.5">
          <span className="size-9 shrink-0 rounded-xl bg-surface-subtle" />
          <span className="flex-1 space-y-2 pt-1">
            <span className="block h-3 w-[70%] rounded bg-surface-subtle" />
            <span className="block h-2.5 w-[45%] rounded bg-surface-subtle" />
          </span>
        </li>
      ))}
    </ul>
  );
}

/** Wording that names the tab, so an empty Leave tab does not read as an empty inbox. */
const EMPTY_COPY: Record<NotificationCategory | 'all', string> = {
  all: 'Nothing yet. Leave requests, announcements, and clock-ins will appear here.',
  ANNOUNCEMENT: 'No announcements yet.',
  ATTENDANCE: 'No clock-ins or clock-outs recorded.',
  CALENDAR: 'No events or holidays announced.',
  LEAVE: 'No leave activity.',
  WORKFORCE: 'Nobody has joined or applied recently.',
};

function EmptyState({ filter }: { filter: NotificationCategory | 'all' }): React.JSX.Element {
  return (
    <div className="flex flex-col items-center gap-3 px-6 py-12 text-center">
      <span className="flex size-12 items-center justify-center rounded-2xl bg-surface-subtle">
        <svg
          aria-hidden="true"
          viewBox="0 0 24 24"
          width={22}
          height={22}
          fill="none"
          stroke="currentColor"
          strokeWidth={1.6}
          strokeLinecap="round"
          strokeLinejoin="round"
          className="text-ink-400"
        >
          <path d="M18 8a6 6 0 1 0-12 0c0 7-3 8-3 8h18s-3-1-3-8" />
          <path d="M13.7 21a2 2 0 0 1-3.4 0" />
        </svg>
      </span>
      <p className="max-w-60 text-sm leading-relaxed text-ink-400">{EMPTY_COPY[filter]}</p>
    </div>
  );
}
