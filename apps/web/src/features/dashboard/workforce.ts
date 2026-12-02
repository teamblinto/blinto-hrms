import type { PersonRef, Whereabouts } from '@repo/types';

/** `whereabouts(p)` (home.js:5-11, D7): label and dot class. */
export const WHERE: Record<Whereabouts, readonly [label: string, cls: string]> = {
  ON_LEAVE: ['On leave', 'c-leave'],
  NOT_IN_YET: ['Not in yet', 'c-none'],
  LEFT: ['Left for the day', 'c-none'],
  IN_OFFICE: ['In office', 'c-ok'],
};

export type Bucket = '' | 'in' | 'leave' | 'out';

/** Tab bucket: in = IN_OFFICE, leave = ON_LEAVE, out = the rest (§7.18). */
export const bucketOf = (w: Whereabouts): Exclude<Bucket, ''> =>
  w === 'IN_OFFICE' ? 'in' : w === 'ON_LEAVE' ? 'leave' : 'out';

/** The four tabs with counts (home.js:14, attendance.js:123). */
export function bucketTabs(rows: readonly { where: Whereabouts }[]) {
  const count = (k: Bucket) => rows.filter((r) => bucketOf(r.where) === k).length;

  return [
    { value: '' as Bucket, label: `All ${String(rows.length)}` },
    { value: 'in' as Bucket, label: `In office ${String(count('in'))}` },
    { value: 'leave' as Bucket, label: `On leave ${String(count('leave'))}` },
    { value: 'out' as Bucket, label: `Not in office ${String(count('out'))}` },
  ];
}

const byName = (a: PersonRef, b: PersonRef) => a.fullName.localeCompare(b.fullName);

/** Workforce Status order (home.js:13): my department first, then in office, then name. */
export function colleaguesOrder<T extends { person: PersonRef; where: Whereabouts }>(
  rows: readonly T[],
  myDepartmentId: string | null,
): T[] {
  const mine = (r: T) =>
    myDepartmentId !== null && r.person.departmentId === myDepartmentId ? 1 : 0;
  const inOffice = (r: T) => (r.where === 'IN_OFFICE' ? 1 : 0);

  return [...rows].sort(
    (a, b) => mine(b) - mine(a) || inOffice(b) - inOffice(a) || byName(a.person, b.person),
  );
}

/** Workforce clock in order (attendance.js:121): clock-in minute, not in = 2000, leave = 3000. */
export function clockOrder<
  T extends { person: PersonRef; where: Whereabouts; day: { clockIn: number | null } },
>(rows: readonly T[]): T[] {
  const key = (r: T) => r.day.clockIn ?? (r.where === 'ON_LEAVE' ? 3000 : 2000);

  return [...rows].sort((a, b) => key(a) - key(b) || byName(a.person, b.person));
}
