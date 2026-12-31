import type { Whereabouts } from '@repo/types';

/** `whereabouts(p)` (home.js:5-11, D7): label and dot class. */
export const WHERE: Record<Whereabouts, readonly [label: string, cls: string]> = {
  ON_LEAVE: ['On Leave', 'c-leave'],
  NOT_IN_YET: ['Not In Yet', 'c-none'],
  LEFT: ['Left for the day', 'c-none'],
  IN_OFFICE: ['In Office', 'c-ok'],
};

export type Bucket = 'all' | 'in' | 'none' | 'leave';
type Kind = Exclude<Bucket, 'all'> | 'gone';

/** The group a colleague is in; people who already left have no tab of their own. */
export const kindOf = (w: Whereabouts): Kind =>
  w === 'IN_OFFICE' ? 'in' : w === 'ON_LEAVE' ? 'leave' : w === 'NOT_IN_YET' ? 'none' : 'gone';

/** For HR: everyone who clocked in today, also the ones who left. */
export const clockKindOf = (r: { day: { clockIn: number | null }; where: Whereabouts }): Kind =>
  r.day.clockIn !== null ? 'in' : r.where === 'ON_LEAVE' ? 'leave' : 'none';

/** `statusTabs` (attendance.js): All, In Office or Clocked In, Not In Yet, On Leave, with counts. */
export function bucketTabs(kinds: readonly Kind[], inLabel: string) {
  const count = (k: Kind) => String(kinds.filter((x) => x === k).length);

  return [
    { value: 'all' as Bucket, label: `All ${String(kinds.length)}` },
    { value: 'in' as Bucket, label: `${inLabel} ${count('in')}` },
    { value: 'none' as Bucket, label: `Not In Yet ${count('none')}` },
    { value: 'leave' as Bucket, label: `On Leave ${count('leave')}` },
  ];
}

const ORDER: readonly Kind[] = ['in', 'none', 'gone', 'leave'];

/** Rows of one tab; "All" lists in office, not in yet, gone, on leave. The server's order stays. */
export const rowsOf = <T>(rows: readonly T[], kind: (r: T) => Kind, tab: Bucket): T[] =>
  tab === 'all'
    ? ORDER.flatMap((k) => rows.filter((r) => kind(r) === k))
    : rows.filter((r) => kind(r) === tab);
