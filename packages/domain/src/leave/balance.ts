import {
  type BalanceRow,
  type BalanceType,
  type LeaveSplit,
  type LeaveType,
  UNPAID_LEAVE,
} from '@repo/types';

import { canHave, categoryOf, daysFor, extraDays, policyDays, typeName } from './categories';
import { leaveDays } from './days';
import {
  isPendingStatus,
  type LeaveOpening,
  type LeavePerson,
  type LeaveReq,
  type LeaveWorld,
  personOf,
  requestsOf,
  trialOf,
  yearOf,
} from './world';

export const CARRY_CAP = 60;

/** ENGINEERING L6: day counts are sums of floats (opening values, half days); keep 2 decimals. */
const days2 = (n: number): number => Math.round(n * 100) / 100;

export interface Balance {
  kind: 'YEARLY' | 'TRIAL';
  rows: BalanceRow[];
}

/**
 * When a balance runs out, the rest comes from the next one: sick, then casual, then annual
 * (`CHAIN`). Other yearly categories only use their own balance; null = no yearly balance.
 */
export function chainOf(world: LeaveWorld, type: LeaveType): BalanceType[] | null {
  const chain = { SICK: ['SICK', 'CASUAL', 'ANNUAL'], CASUAL: ['CASUAL', 'ANNUAL'] }[type];

  return chain ?? (categoryOf(world, type)?.per === 'YEAR' ? [type] : null);
}

export const openingOf = (
  world: LeaveWorld,
  userId: string,
  year: number,
  type: BalanceType,
): LeaveOpening | undefined =>
  world.openings.find((o) => o.userId === userId && o.year === year && o.type === type);

/** The day a year's own changes are read on: today, or the nearest end of another year. */
const readOn = (world: LeaveWorld, year: number): string =>
  year === yearOf(world.today)
    ? world.today
    : year < yearOf(world.today)
      ? `${String(year)}-12-31`
      : `${String(year)}-01-01`;

/** Yearly total: the opening override or the category, own changes, and carried days (§7.9). */
export function yearTotal(
  world: LeaveWorld,
  p: LeavePerson,
  year: number,
  type: BalanceType,
): number {
  const o = openingOf(world, p.id, year, type);
  const own = extraDays(world, p, type, readOn(world, year));

  return Math.max(0, (o?.entitledDays ?? policyDays(world, p, type)) + own) + (o?.carriedDays ?? 0);
}

/** Yearly categories of a full-time person, in display order (`entOf`). */
export const yearlyTypes = (world: LeaveWorld, p: LeavePerson): BalanceType[] =>
  world.categories.filter((c) => c.per === 'YEAR' && canHave(world, p, c)).map((c) => c.code);

interface Allocation {
  request: LeaveReq;
  split: LeaveSplit;
}

/**
 * Which balances pay for each request of a year (`allocate`). Approved leave is counted first,
 * in date order, then pending leave by when it was applied for. Every request uses its own
 * balance before any leftover days move down the chain; the rest is leave without pay.
 */
function allocate(
  world: LeaveWorld,
  userId: string,
  year: number,
  { extra, approvedOnly = false }: { extra?: LeaveReq; approvedOnly?: boolean } = {},
): Allocation[] {
  const p = personOf(world, userId);
  if (trialOf(p)) return [];
  const left: LeaveSplit = {};
  for (const t of yearlyTypes(world, p)) {
    left[t] =
      yearTotal(world, p, year, t) - (openingOf(world, userId, year, t)?.openingUsedDays ?? 0);
  }
  const mine = requestsOf(world, userId).filter(
    (q) =>
      chainOf(world, q.type) &&
      yearOf(q.from) === year &&
      (q.status === 'APPROVED' || (!approvedOnly && isPendingStatus(q.status))) &&
      q.id !== extra?.id,
  );
  const list = [
    ...mine.filter((q) => q.status === 'APPROVED').sort((a, b) => a.from.localeCompare(b.from)),
    ...mine
      .filter((q) => q.status !== 'APPROVED')
      .sort((a, b) => (a.appliedOn ?? '').localeCompare(b.appliedOn ?? '')),
    ...(extra && chainOf(world, extra.type) ? [extra] : []),
  ];
  const take = (split: LeaveSplit, type: BalanceType, want: number): number => {
    const n = Math.min(want, Math.max(0, left[type] ?? 0));
    if (n) {
      split[type] = days2(n);
      left[type] = days2((left[type] ?? 0) - n);
    }
    return days2(want - n);
  };
  const first = list.map((request) => {
    const split: LeaveSplit = {};
    return { request, split, rest: take(split, request.type, leaveDays(world, request)) };
  });

  if (year < (world.coverFromYear ?? year))
    return first.map(({ request, split, rest }) => ({
      request,
      split: rest ? { ...split, [request.type]: days2((split[request.type] ?? 0) + rest) } : split,
    }));

  return first.map(({ request, split, rest }) => {
    let n = rest;
    for (const t of chainOf(world, request.type)?.slice(1) ?? []) n = take(split, t, n);
    if (n > 0) split[UNPAID_LEAVE] = n;
    return { request, split };
  });
}

/** Where a request's days come from (`splitOf`). A form without an id is counted last. */
export function splitOf(world: LeaveWorld, r: LeaveReq): LeaveSplit {
  const own = { [r.type]: leaveDays(world, r) };
  const saved = r.id !== null && r.status !== 'DRAFT';
  const list = allocate(world, r.userId, yearOf(r.from), saved ? {} : { extra: r });

  return list.find((x) => (saved ? x.request.id === r.id : x.request === r))?.split ?? own;
}

/**
 * "Paid from 1 sick + 2 casual, 1 without pay" when a request uses more than its own balance
 * (`splitText`). The leave keeps its own type everywhere; only what pays for it changes.
 */
export function splitText(world: LeaveWorld, r: LeaveReq): string {
  if (!chainOf(world, r.type) || r.status === 'REJECTED' || r.status === 'WITHDRAWN') return '';
  const split = splitOf(world, r);
  const types = Object.keys(split);
  if (types.length === 1 && types[0] === r.type) return '';
  const paid = types
    .filter((t) => t !== UNPAID_LEAVE)
    .map((t) => `${String(split[t])} ${typeName(world, t).toLowerCase()}`);
  const unpaid = split[UNPAID_LEAVE];

  return [
    ...(paid.length ? [`Paid from ${paid.join(' + ')}`] : []),
    ...(unpaid ? [`${String(unpaid)} without pay`] : []),
  ].join(', ');
}

/**
 * `balance(who)`: trial staff have one casual row for the whole period; full-time staff have a
 * row per yearly category for `year`. Days another type took from a balance count there.
 */
export function balance(world: LeaveWorld, userId: string, year: number): Balance {
  const p = personOf(world, userId);
  const tr = trialOf(p);
  const types: BalanceType[] = tr ? ['CASUAL'] : yearlyTypes(world, p);
  const allocated = tr ? [] : allocate(world, userId, year);
  const pool = (type: BalanceType): { q: LeaveReq; n: number }[] =>
    tr
      ? requestsOf(world, userId)
          .filter((q) => q.type === type && q.from >= p.employmentTypeSince)
          .map((q) => ({ q, n: leaveDays(world, q) }))
      : allocated.map((x) => ({ q: x.request, n: x.split[type] ?? 0 }));
  const rows = types.map((type): BalanceRow => {
    const sum = (f: (q: LeaveReq) => boolean): number =>
      days2(
        pool(type)
          .filter((x) => f(x.q))
          .reduce((n, x) => n + x.n, 0),
      );
    const total = days2(tr ? daysFor(world, p, type) : yearTotal(world, p, year, type));
    const opening = tr ? undefined : openingOf(world, userId, year, type);
    const used = days2(
      (opening?.openingUsedDays ?? 0) +
        sum((q) => q.status === 'APPROVED' && q.from <= world.today),
    );
    const booked = sum((q) => q.status === 'APPROVED' && q.from > world.today);
    const left = days2(total - used - booked);

    return {
      type,
      name: typeName(world, type),
      total,
      carried: opening?.carriedDays ?? 0,
      used,
      booked,
      pending: sum((q) => isPendingStatus(q.status)),
      left: Math.max(0, left),
      over: Math.max(0, -left),
    };
  });

  return { kind: tr ? 'TRIAL' : 'YEARLY', rows };
}

export const balanceRow = (b: Balance, type: LeaveType): BalanceRow | undefined =>
  b.rows.find((x) => x.type === type);

/**
 * `carryOf(user, Y)` (SPEC §7.10): unused annual leave of year Y with every approved request
 * counted, also days that paid for casual or sick leave; never negative, capped at 60.
 */
export function carryOf(world: LeaveWorld, userId: string, year: number): number {
  const p = personOf(world, userId);
  const used =
    (openingOf(world, userId, year, 'ANNUAL')?.openingUsedDays ?? 0) +
    allocate(world, userId, year, { approvedOnly: true }).reduce(
      (n, x) => n + (x.split.ANNUAL ?? 0),
      0,
    );

  return Math.min(CARRY_CAP, Math.max(0, days2(yearTotal(world, p, year, 'ANNUAL') - used)));
}
