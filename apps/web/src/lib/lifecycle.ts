import type { LifecycleStatus } from '@repo/types';

/** The filter tabs over anything with a lifecycle: announcements and company events. */
export type LifecycleTab = 'all' | 'current' | 'upcoming' | 'past';

export const LIFECYCLE_TABS: readonly { id: LifecycleTab; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'current', label: 'Current' },
  { id: 'upcoming', label: 'Upcoming' },
  { id: 'past', label: 'Past' },
];

/**
 * What to ask the server for on a tab. The server does the filtering -- this only names the
 * status -- so a tab can never show something the server would have called something else.
 */
export function lifecycleQuery(tab: LifecycleTab): LifecycleStatus[] | undefined {
  switch (tab) {
    case 'all':
      return undefined;
    case 'current':
      return ['CURRENT'];
    case 'upcoming':
      return ['UPCOMING'];
    case 'past':
      return ['PAST'];
  }
}

/** Whether a string is one of the tab ids, for reading one back out of the URL. */
export function isLifecycleTab(value: string | null): value is LifecycleTab {
  return LIFECYCLE_TABS.some((tab) => tab.id === value);
}

/**
 * `5 Oct 2026`, or `5 Oct – 7 Oct 2026` for a span, from `YYYY-MM-DD` dates.
 *
 * Read at noon UTC, so the calendar day is the same wherever the browser is: these are days,
 * not instants, and midnight would slide to the previous day anywhere west of Greenwich.
 */
export function formatDaySpan(startDate: string, endDate: string | null): string {
  const format = (date: string, withYear: boolean): string =>
    new Date(`${date}T12:00:00Z`).toLocaleDateString('en-GB', {
      day: 'numeric',
      month: 'short',
      timeZone: 'UTC',
      ...(withYear ? { year: 'numeric' } : {}),
    });

  if (!endDate || endDate === startDate) {
    return format(startDate, true);
  }

  const sameYear = startDate.slice(0, 4) === endDate.slice(0, 4);

  return `${format(startDate, !sameYear)} – ${format(endDate, true)}`;
}
