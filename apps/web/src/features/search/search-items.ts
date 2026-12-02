import { type Actor, canApplyLeave, canManage } from '@repo/domain';
import type { IsoDate } from '@repo/types';

import { navFor, PATH } from '@/app/nav';
import type { IconName } from '@/design/icons';

export type FindItem = readonly [label: string, icon: IconName, href: string];

/** `findItems()` (topbar.js:35), without payroll and announcements. */
export function findItems(a: Actor, canCorrectToday: boolean, today: IsoDate): FindItem[] {
  return [
    ...navFor(a).map((n): FindItem => [n.label, n.icon, PATH[n.key]]),
    ...(canApplyLeave(a) ? [['Apply for leave', 'calendar', '/leaves/apply'] as const] : []),
    ...(canCorrectToday
      ? [['Correct my time today', 'edit', `/attendance?d=correct&id=${today}`] as const]
      : []),
    ...(canManage(a) ? [['Create event', 'event', '/calendar?d=event'] as const] : []),
    ['Notifications', 'bell', '/dashboard?d=notes'],
    ['Profile settings', 'settings', '/profile'],
  ];
}

/** `findList(q)` (topbar.js:36): case-insensitive substring match. */
export const findMatches = (items: readonly FindItem[], q: string): FindItem[] =>
  items.filter((x) => x[0].toLowerCase().includes(q.trim().toLowerCase()));
