import { fmt, type HolidayLookup, isOff, range, typeLabel, wd } from '@repo/domain';
import {
  type CalendarEvent,
  type CalendarLeaveEntry,
  type CalendarMonth,
  CORE_LEAVE_TYPES,
  type IsoDate,
  type PersonRef,
} from '@repo/types';

import type { PhoneCalItem } from '@/design/phone-calendar';

export type Kind = 'annual' | 'casual' | 'sick' | 'other' | 'leave' | 'event' | 'holiday';

/** Annual, casual and sick leave have their own colour; every other category shares one. */
const kindOf = (type: string): Kind =>
  (CORE_LEAVE_TYPES as readonly string[]).includes(type) ? (type.toLowerCase() as Kind) : 'other';

/** Legend buttons (screens.js:58): HR-family see leave types, colleagues only "On leave". */
export const monthKinds = (manage: boolean, data: CalendarMonth | undefined): [Kind, string][] => [
  ...(manage
    ? ([
        ['annual', 'Annual'],
        ['casual', 'Casual'],
        ['sick', 'Sick'],
        ...(data && monthItems('other', data).length ? [['other', 'Other leave']] : []),
      ] as [Kind, string][])
    : ([['leave', 'On leave']] as [Kind, string][])),
  ['event', 'Company event'],
  ['holiday', 'Public holiday'],
];

export const covers = (x: { from: IsoDate; to: IsoDate }, d: IsoDate): boolean =>
  d >= x.from && d <= x.to;
export const eventOn = (e: CalendarEvent, d: IsoDate): boolean =>
  d >= e.startDate && d <= e.endDate;

/** The class and text of a leave chip, or "On leave" when the API hides the type from the viewer. */
export function leaveCell(l: CalendarLeaveEntry): { cls: string; text: string } {
  if (!l.type) return { cls: 'leave', text: 'On leave' };

  return { cls: kindOf(l.type), text: l.typeName ?? '' };
}

/** `companyDay(d)` (mobile.js:28-32): the phone calendar's list for one day. */
export function companyDay(
  data: CalendarMonth | undefined,
  holidays: HolidayLookup & { get(d: IsoDate): string | undefined },
  d: IsoDate,
  detailsHref: (id: string) => string,
): PhoneCalItem[] {
  const name = holidays.get(d);

  return [
    ...(name ? [{ c: 'dt-hol', t: name, s: 'Public holiday' }] : []),
    ...(data?.events ?? [])
      .filter((e) => eventOn(e, d))
      .map((e) => ({ c: 'dt-ev', t: e.title, s: e.timeText, href: detailsHref(e.id) })),
    ...(data?.leave ?? [])
      .filter((l) => covers(l, d) && (l.everyDay || !isOff(d, holidays)))
      .map((l) => ({
        c: l.type ? `dt-lv dt-${leaveCell(l).cls}` : 'dt-lv',
        t: l.person.fullName,
        person: l.person,
        s: l.type ? `${typeLabel(l.typeName ?? '')}${l.half ? `, ${l.half}` : ''}` : 'On leave',
      })),
  ];
}

export interface KindItem {
  d: IsoDate;
  t: string;
  s: string;
  person?: PersonRef;
  eventId?: string;
}

/** `monthItems(k)` (screens.js:60-64): everything of one kind in the month on screen. */
export function monthItems(k: Kind, data: CalendarMonth): KindItem[] {
  const first = `${data.month}-01`;
  const startOf = (d: IsoDate) => (d < first ? first : d);
  const list: KindItem[] =
    k === 'event'
      ? data.events.map((e) => ({
          d: startOf(e.startDate),
          t: e.title,
          s: `${wd(e.startDate)}, ${e.timeText}`,
          eventId: e.id,
        }))
      : k === 'holiday'
        ? data.holidays.map((h) => ({ d: h.date, t: h.name, s: wd(h.date) }))
        : data.leave
            .filter((l) => k === 'leave' || (l.type !== null && kindOf(l.type) === k))
            .map((l) => ({
              d: startOf(l.from),
              person: l.person,
              t: l.person.fullName,
              s: range(l) + (l.type ? `, ${typeLabel(l.typeName ?? '')}` : ''),
            }));

  return list.sort((a, b) => a.d.localeCompare(b.d));
}

export const monthLong = (month: string): string =>
  fmt(`${month}-01`, { month: 'long', year: 'numeric' });

export const shiftMonth = (month: string, n: number): string => {
  const [y = 0, m = 1] = month.split('-').map(Number);

  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
};
