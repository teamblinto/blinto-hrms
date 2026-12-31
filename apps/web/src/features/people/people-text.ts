import { addDays, fmt, paidDays, Period, threeMonths } from '@repo/domain';
import type { EmploymentType, IsoDate, LeaveRulesView, MemberListItem, Role } from '@repo/types';

import { worksIn } from '@/lib/departments';

/** The prototype's type names (people.js:3). */
export const TYPE_LABEL: Record<EmploymentType, string> = {
  FULL_TIME: 'Full time',
  PROBATION: 'Probation',
  INTERN: 'Intern',
};
/** System access shown on a member (people.js `accessOf`). */
export const ACCESS_LABEL: Record<Role, string> = {
  EMPLOYEE: 'Employee',
  HR: 'HR',
  ADMIN: 'Admin',
  OWNER: 'Owner',
};
export const TYPES: readonly EmploymentType[] = ['FULL_TIME', 'PROBATION', 'INTERN'];

/** people.js:7 */
export const endLabel = (t: EmploymentType): string =>
  t === 'INTERN' ? 'Internship end date' : 'Probation end date';

/** people.js:13, from the current rules. */
export const typeHelp = (
  t: EmploymentType,
  { rules, categories }: Pick<LeaveRulesView, 'rules' | 'categories'>,
): string =>
  t === 'FULL_TIME'
    ? `Leave each year: ${categories
        .filter(
          (c) => c.per === 'YEAR' && c.active && !c.assignedOnly && c.employmentTypes.includes(t),
        )
        .map((c) => `${String(c.days)} ${c.name.toLowerCase()}`)
        .join(', ')
        .replace(/, ([^,]*)$/, ' and $1')} days.`
    : `Leave: ${paidDays(rules.trial[t])} in total until the end date, for an emergency or sickness.`;

/** ui.js:56 */
export const trialNote = (
  p: { employmentType: EmploymentType; trialEndsOn: IsoDate | null },
  today: IsoDate,
): string =>
  p.employmentType === 'FULL_TIME' || !p.trialEndsOn
    ? ''
    : `${Period(p.employmentType)} ${p.trialEndsOn < today ? 'ended' : 'ends'} ${fmt(p.trialEndsOn)}.`;

/** The default trial end (people.js:84). */
export const defaultEnd = threeMonths;

export interface MemberFilters {
  q: string;
  dept: string;
  type: EmploymentType | 'FORMER' | '';
}

/**
 * `match` + the type filter (screens.js:54, people.js:33); the owner has no type. Former members
 * only show with their own filter.
 */
export const filterMembers = (
  list: readonly MemberListItem[],
  f: MemberFilters,
): MemberListItem[] =>
  list.filter(
    (p) =>
      (!f.q || (p.fullName + (p.jobTitle ?? '')).toLowerCase().includes(f.q.toLowerCase())) &&
      worksIn(p, f.dept) &&
      p.former === (f.type === 'FORMER') &&
      (!f.type || f.type === 'FORMER' || (p.employmentType === f.type && p.role !== 'OWNER')),
  );

/** Pill counts (people.js:24, 29). */
export const typeCount = (list: readonly MemberListItem[], t: EmploymentType): number =>
  list.filter((p) => !p.former && p.employmentType === t && p.role !== 'OWNER').length;

/** The months a record can show: joining month (or this month) to this month (attendance.js:39-45). */
export function monthSpan(
  joinedOn: IsoDate,
  today: IsoDate,
  month: string,
): { first: string; last: string; start: IsoDate; end: IsoDate } {
  const first = (joinedOn < today ? joinedOn : today).slice(0, 7);
  const last = today.slice(0, 7);
  const [y = 0, m = 1] = month.split('-').map(Number);
  const end =
    month === last ? today : addDays(new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10), -1);

  return { first, last, start: month === first ? joinedOn : `${month}-01`, end };
}
