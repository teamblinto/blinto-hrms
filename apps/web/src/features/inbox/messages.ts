import type { NotificationItem } from '@repo/types';

/** `MSG_TYPES` (inbox.js): the type of a message, from its icon. */
const TYPE_OF: Record<string, string> = {
  calendar: 'Leave',
  document: 'Leave',
  clock: 'Attendance',
  timesheet: 'Attendance',
  horn: 'Announcements',
  event: 'Announcements',
  tasks: 'Onboarding',
  team: 'Team',
};
export const MESSAGE_TYPES = [...new Set(Object.values(TYPE_OF))];
export const typeOf = (n: NotificationItem): string => TYPE_OF[n.icon] ?? '';

/** Newest first; "Today" and "Upcoming" on top. Ties keep the server's order. */
const rank = (n: NotificationItem): number =>
  n.when === 'Today' || n.when === 'Upcoming' ? Infinity : Date.parse(n.when) || 0;
export const newestFirst = (items: readonly NotificationItem[]): NotificationItem[] =>
  [...items].sort((a, b) => (rank(a) === rank(b) ? 0 : rank(b) - rank(a)));
