import type { BalanceRow, BalanceType, LeaveRules, LeaveType } from '@repo/types';

import { reqDays } from './days';
import {
  isPendingStatus,
  type LeaveOpening,
  type LeavePerson,
  type LeaveWorld,
  personOf,
  requestsOf,
  trialOf,
} from './world';

export const BALANCE_TYPES: readonly BalanceType[] = ['ANNUAL', 'CASUAL', 'SICK'];

export const isBalanceType = (t: LeaveType): t is BalanceType =>
  (BALANCE_TYPES as readonly string[]).includes(t);

export const CARRY_CAP = 60;

/** ENGINEERING L6: day counts are sums of floats (opening values, half days); keep 2 decimals. */
const days2 = (n: number): number => Math.round(n * 100) / 100;

export interface Balance {
  kind: 'YEARLY' | 'TRIAL';
  rows: BalanceRow[];
}

export const openingOf = (
  world: LeaveWorld,
  userId: string,
  year: number,
  type: BalanceType,
): LeaveOpening | undefined =>
  world.openings.find((o) => o.userId === userId && o.year === year && o.type === type);

/** Full-time yearly total: opening override or the rules, plus carried days (SPEC §7.9). */
export function yearTotal(
  world: LeaveWorld,
  p: LeavePerson,
  year: number,
  type: BalanceType,
  rules: LeaveRules = world.rules,
): number {
  const o = openingOf(world, p.id, year, type);

  return (o?.entitledDays ?? rules.entitlement[type]) + (o?.carriedDays ?? 0);
}

/**
 * `balance(who)` (ui.js:35-47) with D4/D5: trial staff have one Casual row for the whole
 * period; full-time staff have yearly Annual, Casual and Sick rows for `year`.
 */
export function balance(world: LeaveWorld, userId: string, year: number): Balance {
  const p = personOf(world, userId);
  const tr = trialOf(p);
  const types: readonly BalanceType[] = tr ? ['CASUAL'] : BALANCE_TYPES;
  const rows = types.map((type): BalanceRow => {
    const opening = tr ? undefined : openingOf(world, p.id, year, type);
    const total = days2(tr ? world.rules.trial[tr] : yearTotal(world, p, year, type));
    const mine = requestsOf(world, p.id).filter(
      (q) =>
        q.type === type && (tr ? q.from >= p.employmentTypeSince : q.from.startsWith(String(year))),
    );
    const sum = (f: (q: (typeof mine)[number]) => boolean): number =>
      days2(mine.filter(f).reduce((n, q) => n + reqDays(q, world.holidays), 0));
    const used = days2(
      (opening?.openingUsedDays ?? 0) +
        sum((q) => q.status === 'APPROVED' && q.from <= world.today),
    );
    const booked = sum((q) => q.status === 'APPROVED' && q.from > world.today);
    const pending = sum((q) => isPendingStatus(q.status));
    const left = days2(total - used - booked);

    return {
      type,
      total,
      used,
      booked,
      pending,
      left: Math.max(0, left),
      over: Math.max(0, -left),
    };
  });

  return { kind: tr ? 'TRIAL' : 'YEARLY', rows };
}

export const balanceRow = (b: Balance, type: LeaveType): BalanceRow | undefined =>
  b.rows.find((x) => x.type === type);

/**
 * `carryOf(user, Y)` (SPEC §7.10): unused Annual leave of year Y with every approved request
 * counted, never negative, capped at 60.
 */
export function carryOf(world: LeaveWorld, userId: string, year: number): number {
  const p = personOf(world, userId);
  const used =
    (openingOf(world, userId, year, 'ANNUAL')?.openingUsedDays ?? 0) +
    requestsOf(world, userId)
      .filter(
        (q) => q.type === 'ANNUAL' && q.status === 'APPROVED' && q.from.startsWith(String(year)),
      )
      .reduce((n, q) => n + reqDays(q, world.holidays), 0);

  return Math.min(CARRY_CAP, Math.max(0, days2(yearTotal(world, p, year, 'ANNUAL') - used)));
}
