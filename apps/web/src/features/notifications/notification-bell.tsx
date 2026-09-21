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
import { leaveApi } from '@/data/api';
import { useCurrentUser } from '@/features/auth/session-context';
import { cn } from '@/lib/cn';
import { isEnumToken } from '@/lib/labels';

import { EnumBadge } from '@/components/ui/enum-badge';

import { NotificationAvatar } from './notification-avatar';
import { toneFor } from './notification-visuals';

/** Tabs across the top of the panel. Attendance is the noisy one, so it can be stepped past. */
const FILTERS: { label: string; value: NotificationCategory | 'all' }[] = [
  { label: 'All', value: 'all' },
  { label: 'Leave', value: 'LEAVE' },
  { label: 'News', value: 'ANNOUNCEMENT' },
  { label: 'Calendar', value: 'CALENDAR' },
  { label: 'Attendance', value: 'ATTENDANCE' },
];

/** Where clicking a notification takes you when it is not about one particular thing. */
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
  const user = useCurrentUser();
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

  /**
   * Where a notification about one leave request leads: the request itself, on the page
   * it belongs to.
   *
   * "Your leave was approved" is about the reader's own request and lands on My Leaves;
   * "Rafi requested leave" is about somebody else's and lands on Employee Leaves. The
   * request is fetched to tell the two apart, because the notification carries only its
   * id. A request the reader can no longer open -- deleted, or theirs to read no longer --
   * falls back to the section.
   */
  async function destinationFor(notification: Notification): Promise<string> {
    const section = ROUTE_BY_CATEGORY[notification.category];

    if (
      notification.category !== 'LEAVE' ||
      notification.entityType !== 'leave_request' ||
      !notification.entityId
    ) {
      return section;
    }

    try {
      const request = await leaveApi.request(notification.entityId);
      const page = request.employee.id === user.id ? ROUTES.leaves : ROUTES.leaveHistory;

      return `${page}?request=${request.id}`;
    } catch {
      return section;
    }
  }

  function openNotification(notification: Notification): void {
    if (!notification.readAt) {
      markRead.mutate({ ids: [notification.id] });
    }

    setOpen(false);
    void destinationFor(notification).then((to) => navigate(to));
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
          {/*
            A tinted header, so the panel has a top rather than starting mid-list. The wash
            runs out to white on the right, which keeps "Mark all read" on plain ground where
            a link belongs.
          */}
          <header className="flex items-center justify-between gap-3 border-b border-line-200 bg-linear-to-r from-brand-50 via-brand-50/40 to-white px-4 py-3">
            <div className="flex items-center gap-2">
              <h2 className="font-display text-base font-bold tracking-tight text-ink-900">
                Notifications
              </h2>
              {unread > 0 ? (
                <span className="rounded-full bg-brand-500 px-2 py-0.5 text-xs font-bold text-white tabular-nums shadow-brand">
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
          {/*
            The track scrolls but shows no bar. Five tabs do not fit 400px, and a full-width
            grey scrollbar under them drew more attention than the tabs themselves; the
            partially visible last tab is the affordance instead.
          */}
          <div className="border-b border-line-200 px-3 py-2.5">
            <div className="flex gap-0.5 overflow-x-auto rounded-xl bg-surface-subtle p-1 scrollbar-none">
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
                      // The active tab is brand-tinted rather than plain white. Against a
                      // grey track a white chip is a difference of a few percent, which on a
                      // dim screen leaves the panel looking like it has no tab selected.
                      active
                        ? 'bg-white text-brand-600 shadow-card ring-1 ring-brand-100'
                        : 'text-ink-500 hover:bg-white/60 hover:text-ink-800',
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
                  <h3 className="sticky top-0 z-10 flex items-center gap-2 border-b border-line-200 bg-surface-muted/95 px-4 py-1.5 text-[10px] font-bold tracking-wider text-ink-500 uppercase backdrop-blur-sm">
                    {group.label}
                    {/* A hairline out to the edge, so the heading reads as a divider with a
                        label on it rather than as the first row of the group. */}
                    <span aria-hidden="true" className="h-px flex-1 bg-line-200" />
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

/**
 * The person's name lifted out of the sentence the server wrote.
 *
 * Titles arrive as one string -- "Rafsan Zahid arrived late" -- which is correct prose and
 * poor scanning: at a glance every row is a grey paragraph. Splitting the leading name lets
 * it be set in a darker, heavier face while the verb stays quiet, so a column of rows reads
 * as a list of people rather than a list of sentences.
 *
 * Presentational only, and it fails safe: a title that does not begin with the actor's name
 * -- anything the server phrases differently, in any wording it gains later -- is rendered
 * whole, exactly as before.
 *
 * The remainder is taken verbatim, punctuation and leading space included, and nothing is
 * inserted between the two halves. Trimming it and re-joining with a space is the obvious
 * implementation and it is wrong: "Fatema Akter's Sick Leave was approved" comes back as a
 * name and an apostrophe, and the space would render "Fatema Akter 's".
 */
function splitActorName(
  title: string,
  actorName: string | undefined,
): { name: string | null; rest: string } {
  if (!actorName || !title.startsWith(actorName)) {
    return { name: null, rest: title };
  }

  return { name: actorName, rest: title.slice(actorName.length) };
}

function NotificationRow({
  notification,
  onOpen,
}: {
  notification: Notification;
  onOpen: () => void;
}): React.JSX.Element {
  const isUnread = !notification.readAt;
  const tone = toneFor(notification.type);
  const { name, rest } = splitActorName(notification.title, notification.actor?.fullName);

  return (
    <button
      type="button"
      onClick={onOpen}
      className={cn(
        'group relative flex w-full items-start gap-3 border-b border-line-200 px-4 py-3 text-left',
        'transition-colors duration-150 last:border-b-0',
        // Unread is tinted *and* carries a rule down its left edge. The tint alone is a 6%
        // wash that disappears on a dim laptop screen, while the rule survives any display
        // and any colour-vision deficiency.
        //
        // The rule takes the notification's own tone rather than a fixed brand blue, so the
        // colour of the edge, the badge on the avatar and any status pill all agree -- and a
        // scroll down the panel shows where the red and amber rows are before a word is read.
        isUnread ? 'bg-brand-50/40 hover:bg-brand-50' : 'bg-white hover:bg-surface-subtle',
      )}
    >
      {isUnread ? (
        <span aria-hidden="true" className={cn('absolute inset-y-0 left-0 w-0.75', tone.rule)} />
      ) : null}

      <NotificationAvatar notification={notification} />

      <span className="min-w-0 flex-1">
        <span className="flex items-start justify-between gap-2">
          <span className="text-sm leading-snug text-ink-600">
            {name ? (
              <span className="font-bold tracking-[-0.01em] text-ink-900">{name}</span>
            ) : null}
            <span className={cn(isUnread ? 'font-medium text-ink-700' : 'text-ink-500')}>
              {rest}
            </span>
          </span>

          {/*
            The time in its own quiet chip rather than as loose grey text. It is the one
            thing on the row that is not prose, and boxing it stops the eye reading
            "late 7m" as a phrase.
          */}
          <span className="mt-px shrink-0 rounded-md bg-surface-subtle px-1.5 py-0.5 text-[10px] font-semibold text-ink-400 tabular-nums">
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
        <span aria-hidden="true" className={cn('mt-2 size-2 shrink-0 rounded-full', tone.rule)} />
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
          <span className="size-10 shrink-0 rounded-xl bg-surface-subtle" />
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
