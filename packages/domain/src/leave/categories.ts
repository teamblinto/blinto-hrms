import {
  type EmploymentType,
  type IsoDate,
  type LeaveCategory,
  type LeaveType,
  type LeaveTypeOption,
  UNPAID_LEAVE,
  UNPAID_LEAVE_NAME,
} from '@repo/types';

import { dayLabel } from '../format';
import { type LeaveAdjustment, type LeavePerson, type LeaveWorld, trialOf } from './world';

export const categoryOf = (
  world: Pick<LeaveWorld, 'categories'>,
  type: LeaveType | null,
): LeaveCategory | undefined => world.categories.find((c) => c.code === type);

/** "Annual", or "Leave without pay". */
export const typeName = (world: Pick<LeaveWorld, 'categories'>, type: LeaveType): string =>
  type === UNPAID_LEAVE ? UNPAID_LEAVE_NAME : (categoryOf(world, type)?.name ?? type);

/** The leave counts every calendar day, like maternity leave (`allDays`). */
export const everyDay = (world: Pick<LeaveWorld, 'categories'>, type: LeaveType | null): boolean =>
  categoryOf(world, type)?.count === 'ALL';

/** Full months since joining (`servedMonths`). */
export function servedMonths(joinedOn: IsoDate, today: IsoDate): number {
  const [ay = 0, am = 0, ad = 0] = joinedOn.split('-').map(Number);
  const [by = 0, bm = 0, bd = 0] = today.split('-').map(Number);

  return (by - ay) * 12 + bm - am - (bd < ad ? 1 : 0);
}

/** Who can use a category (`canHave`). Trial staff take casual leave from their own paid days. */
export const canHave = (
  world: Pick<LeaveWorld, 'today'>,
  p: LeavePerson,
  c: LeaveCategory,
): boolean =>
  c.active &&
  (p.categories.includes(c.code) ||
    (trialOf(p) !== null && c.code === 'CASUAL') ||
    (!c.assignedOnly &&
      c.employmentTypes.includes(p.employmentType) &&
      servedMonths(p.joinedOn, world.today) >= c.monthsOfService));

export const HALF_DAY_TYPES: readonly LeaveType[] = ['CASUAL', 'SICK'];

/** What a person can apply for, in order (`typesFor`). */
export const typesFor = (world: LeaveWorld, p: LeavePerson): LeaveTypeOption[] => [
  ...world.categories
    .filter((c) => canHave(world, p, c))
    .map((c) => ({
      type: c.code,
      name: c.name,
      half: HALF_DAY_TYPES.includes(c.code),
      everyDay: c.count === 'ALL',
    })),
  ...(trialOf(p)
    ? []
    : [{ type: UNPAID_LEAVE, name: UNPAID_LEAVE_NAME, half: false, everyDay: false }]),
];

/** A person's own changes for a type that still count (`adjOf`). */
export const adjustmentsOf = (
  world: Pick<LeaveWorld, 'adjustments'>,
  userId: string,
  type: LeaveType,
  employmentType: EmploymentType,
): LeaveAdjustment[] =>
  world.adjustments.filter(
    (x) =>
      x.userId === userId && x.type === type && !x.removed && x.employmentType === employmentType,
  );

/** Days HR added to (or took from) a person on `on` (`extraDays`). */
export const extraDays = (
  world: Pick<LeaveWorld, 'adjustments'>,
  p: Pick<LeavePerson, 'id' | 'employmentType'>,
  type: LeaveType,
  on: IsoDate,
  employmentType: EmploymentType = p.employmentType,
): number =>
  adjustmentsOf(world, p.id, type, employmentType)
    .filter((x) => x.startsOn <= on)
    .reduce((n, x) => n + x.after - x.before, 0);

/** Days the policy gives, before a person's own changes (`policyDays`). */
export function policyDays(world: LeaveWorld, p: LeavePerson, type: LeaveType): number {
  const trial = trialOf(p);

  return trial && type === 'CASUAL'
    ? world.rules.trial[trial]
    : (categoryOf(world, type)?.days ?? 0);
}

/** A person's allocated days (`daysFor`): the policy plus their own changes, never negative. */
export const daysFor = (
  world: LeaveWorld,
  p: LeavePerson,
  type: LeaveType,
  on: IsoDate = world.today,
): number => Math.max(0, policyDays(world, p, type) + extraDays(world, p, type, on));

/** A change HR planned for later, or undefined (`plannedAdj`). */
export const plannedAdjustment = (
  world: LeaveWorld,
  p: LeavePerson,
  type: LeaveType,
): LeaveAdjustment | undefined =>
  adjustmentsOf(world, p.id, type, p.employmentType).find((x) => x.startsOn > world.today);

/**
 * Days before and after a change (`adjPair`). A planned change follows whatever the days are
 * when it starts.
 */
export function adjustmentPair(world: LeaveWorld, x: LeaveAdjustment): [number, number] {
  const p = world.people.get(x.userId);
  if (!p || x.removed || x.startsOn <= world.today || x.employmentType !== p.employmentType)
    return [x.before, x.after];
  const after = daysFor(world, p, x.type, x.startsOn);

  return [Math.max(0, after - x.after + x.before), after];
}

/** "14 days every year", "120 days each time, every calendar day counts" (`catSummary`). */
export const categorySummary = (c: Pick<LeaveCategory, 'days' | 'per' | 'count'>): string =>
  `${dayLabel(c.days)} ${c.per === 'YEAR' ? 'every year' : 'each time'}${c.count === 'ALL' ? ', every calendar day counts' : ''}`;

export const EMPLOYMENT_NAME: Record<EmploymentType, string> = {
  FULL_TIME: 'Full time',
  PROBATION: 'Probation',
  INTERN: 'Intern',
};

/** "Full time, after 6 months", "Only people HR adds (2)" (`catWho`). */
export const categoryWho = (
  c: Pick<LeaveCategory, 'assignedOnly' | 'employmentTypes' | 'monthsOfService'>,
  people: number,
): string =>
  c.assignedOnly
    ? `Only people HR adds (${String(people)})`
    : `${c.employmentTypes.map((t) => EMPLOYMENT_NAME[t]).join(', ')}${
        c.monthsOfService
          ? `, after ${String(c.monthsOfService)} ${c.monthsOfService === 1 ? 'month' : 'months'}`
          : ''
      }`;
