import {
  LEAVE_OVERLAP_MESSAGE,
  type LeaveRules,
  type LeaveType,
  type PolicyCall,
  UNPAID_LEAVE,
} from '@repo/types';

import { dayLabel, fmt, paidDays, period, typeLabel } from '../format';
import { daysBetween, eachDay, workingDays } from '../time';
import { balance, balanceRow, chainOf, splitOf } from './balance';
import { categoryOf, daysFor, extraDays, typeName } from './categories';
import { leaveDays } from './days';
import {
  appliedBefore,
  currentTrial,
  isLive,
  isPendingStatus,
  type LeaveReq,
  type LeaveWorld,
  personOf,
  requestsOf,
  type TrialPeriod,
  trialOf,
  yearOf,
} from './world';

const call = (kind: PolicyCall['kind'], text: string): PolicyCall => ({ kind, text });

/** Notice in calendar days for a type (0 = none). */
export const noticeFor = (rules: LeaveRules, type: LeaveType): number =>
  (rules.notice as Partial<Record<LeaveType, number>>)[type] ?? 0;

export const isSick = (r: Pick<LeaveReq, 'type' | 'urgency'>): boolean =>
  r.type === 'SICK' || (r.type === 'CASUAL' && r.urgency === 'SICKNESS');

export const needsCert = (
  r: Pick<LeaveReq, 'type' | 'urgency' | 'from' | 'to' | 'half'>,
  world: Pick<LeaveWorld, 'holidays' | 'categories'>,
  rules: LeaveRules,
): boolean => isSick(r) && !!rules.sickCert && leaveDays(world, r) >= rules.sickCert;

export const sickCertText = (n: number): string =>
  !n
    ? ''
    : n === 1
      ? 'Sick leave needs a medical certificate.'
      : `${String(n)} or more sick days in a row need a medical certificate.`;

/** Days of a request that the trial allowance of `trialPeriod` does not cover (`unpaidDays`). */
export function trialUnpaidDays(
  world: LeaveWorld,
  r: LeaveReq,
  trialPeriod: TrialPeriod | null,
  rules: LeaveRules,
): number {
  if (!trialPeriod || r.type !== 'CASUAL') return 0;
  const used = requestsOf(world, r.userId)
    .filter(
      (q) =>
        q.id !== r.id &&
        q.type === 'CASUAL' &&
        q.from >= trialPeriod.since &&
        (q.status === 'APPROVED' || isPendingStatus(q.status)) &&
        (!r.id || appliedBefore(q, r)),
    )
    .reduce((n, q) => n + leaveDays(world, q), 0);
  const n = leaveDays(world, r);
  const own = extraDays(world, personOf(world, r.userId), 'CASUAL', world.today, trialPeriod.type);

  return Math.min(n, Math.max(0, used + n - rules.trial[trialPeriod.type] - own));
}

/** Days of a request that will normally be leave without pay (`unpaidDays`). */
export function unpaidDays(world: LeaveWorld, r: LeaveReq): number {
  const p = personOf(world, r.userId);
  if (categoryOf(world, r.type)?.per === 'EVENT')
    return Math.max(0, leaveDays(world, r) - daysFor(world, p, r.type));
  if (!trialOf(p)) return chainOf(world, r.type) ? (splitOf(world, r)[UNPAID_LEAVE] ?? 0) : 0;

  return trialUnpaidDays(world, r, currentTrial(p), world.rules);
}

const and = (list: string[]): string => list.join(', ').replace(/, ([^,]*)$/, ' and $1');

/** Says where the days come from when a request needs more than its own balance (`checks`). */
function splitCall(world: LeaveWorld, r: LeaveReq): PolicyCall | null {
  const chain = chainOf(world, r.type);
  const b = balance(world, r.userId, yearOf(r.from));
  if (!chain || !balanceRow(b, r.type)) return null;
  const word = (t: LeaveType): string => typeName(world, t).toLowerCase();
  const left = (t: LeaveType): number => balanceRow(b, t)?.left ?? 0;
  const split = splitOf(world, r);
  const own = split[r.type] ?? 0;
  const unpaid = split[UNPAID_LEAVE] ?? 0;
  const rest = Object.entries(split)
    .filter(([t]) => t !== r.type)
    .map(([t, n]) =>
      t === UNPAID_LEAVE
        ? `${dayLabel(n)} will be leave without pay`
        : `${dayLabel(n)} will come from ${word(t)} leave`,
    );
  if (!rest.length) return null;
  const held = unpaid
    ? chain
        .slice(1)
        .filter((t) => !split[t] && left(t) > 0)
        .map(
          (t) =>
            `The ${dayLabel(left(t))} of ${word(t)} leave left ${left(t) === 1 ? 'is' : 'are'} already held by a pending request.`,
        )
    : [];
  const empty = chain.filter((t) => !split[t] && left(t) <= 0).map(word);
  const lead = own
    ? `Your ${word(r.type)} balance covers ${dayLabel(own)}.`
    : empty.length
      ? `Your ${and(empty)} ${empty.length > 1 ? 'balances are' : 'balance is'} used up.`
      : '';
  const what =
    unpaid === leaveDays(world, r)
      ? unpaid > 1
        ? `All ${dayLabel(unpaid)} will be leave without pay`
        : 'It will be leave without pay'
      : and(rest);

  return call(
    unpaid ? 'warn' : 'info',
    `${lead} ${what}.${held.length ? ` ${held.join(' ')}` : ''}`.trim(),
  );
}

/**
 * Same-team overlap (ui.js:49-53): planned leave (Annual, Casual) of active colleagues in the
 * same department, in `status`, on a working day of `r`.
 */
export function overlaps(
  world: LeaveWorld,
  r: Pick<LeaveReq, 'id' | 'userId' | 'from' | 'to' | 'half'>,
  status: 'APPROVED' | 'PENDING',
): LeaveReq[] {
  const dept = personOf(world, r.userId).departmentId;
  if (!dept) return [];
  const days = workingDays(r.from, r.to, world.holidays);

  return world.requests.filter((q) => {
    const colleague = world.people.get(q.userId);

    return (
      q.id !== r.id &&
      q.userId !== r.userId &&
      colleague?.active === true &&
      colleague.departmentId === dept &&
      (q.type === 'ANNUAL' || q.type === 'CASUAL') &&
      (status === 'APPROVED' ? q.status === 'APPROVED' : isPendingStatus(q.status)) &&
      days.some((d) => d >= q.from && d <= q.to) &&
      !(r.half && q.half && r.half !== q.half)
    );
  });
}

/** Casual days per month (`YYYY-MM`) of `list`. */
function casualMonths(world: LeaveWorld, list: LeaveReq[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const q of list) {
    for (const d of workingDays(q.from, q.to, world.holidays)) {
      m.set(d.slice(0, 7), (m.get(d.slice(0, 7)) ?? 0) + (q.half ? 0.5 : 1));
    }
  }
  return m;
}

export const monthsOf = (r: Pick<LeaveReq, 'from' | 'to'>): string[] => [
  ...new Set(eachDay(r.from, r.to).map((d) => d.slice(0, 7))),
];

export const monthName = (k: string): string => fmt(`${k}-01`, { month: 'long' });

/**
 * Policy checks on a draft or submitted request (ui.js:82-101). They flag, they never block.
 * A request without an id is a form being previewed.
 */
export function checks(world: LeaveWorld, r: LeaveReq): PolicyCall[] {
  const p = personOf(world, r.userId);
  const rules = world.rules;
  const tr = trialOf(p);
  const out: PolicyCall[] = [];
  const n = leaveDays(world, r);
  const notice = daysBetween(r.appliedOn ?? world.today, r.from);
  const need = tr && r.type === 'CASUAL' ? 0 : noticeFor(rules, r.type);
  const name = typeLabel(typeName(world, r.type));

  if (need && notice < need) {
    out.push(
      call(
        'warn',
        `${name} normally needs ${String(need)} calendar days' notice. This gives ${String(Math.max(0, notice))}. HR will review it as an exception.`,
      ),
    );
  }
  if (r.type === 'ANNUAL' && n > rules.maxAnnualAtOnce) {
    out.push(
      call(
        'warn',
        `This is ${String(n)} working days. Annual leave is normally up to ${String(rules.maxAnnualAtOnce)} at one time.`,
      ),
    );
  }
  if (r.type === 'CASUAL') {
    if (n >= rules.maxCasualInRow) {
      out.push(
        call(
          'warn',
          `${dayLabel(rules.maxCasualInRow)} or more of casual leave in a row ${rules.maxCasualInRow === 1 ? 'needs' : 'need'} HR review.`,
        ),
      );
    }
    const m = tr
      ? new Map<string, number>()
      : casualMonths(world, [
          ...requestsOf(world, r.userId).filter(
            (q) => q.type === 'CASUAL' && q.id !== r.id && isLive(q.status),
          ),
          r,
        ]);
    for (const k of monthsOf(r)) {
      const v = m.get(k) ?? 0;
      if (v > rules.maxCasualPerMonth) {
        out.push(
          call(
            'warn',
            `This makes ${String(v)} casual days in ${monthName(k)}. The normal limit is ${String(rules.maxCasualPerMonth)}.`,
          ),
        );
      }
    }
  }
  if ((r.type === 'SICK' || tr) && needsCert(r, world, rules) && !r.hasCertificate) {
    out.push(call('warn', sickCertText(rules.sickCert)));
  }
  if (tr && r.type === 'CASUAL') {
    const u = unpaidDays(world, r);
    if (u) {
      out.push(
        call(
          'warn',
          `${dayLabel(u)} ${u > 1 ? 'are' : 'is'} over the ${paidDays(daysFor(world, p, 'CASUAL'))} for the ${period(tr)} period and will normally be leave without pay. HR checks for any other paid leave before deciding.`,
        ),
      );
    }
  }
  if (categoryOf(world, r.type)?.per === 'EVENT') {
    const u = unpaidDays(world, r);
    if (u) {
      out.push(
        call(
          'warn',
          `${name} is ${dayLabel(daysFor(world, p, r.type))} each time. The other ${dayLabel(u)} will normally be leave without pay.`,
        ),
      );
    }
  }
  const split = tr ? null : splitCall(world, r);
  if (split) out.push(split);
  if (r.type === 'ANNUAL' || r.type === 'CASUAL') {
    if (overlaps(world, r, 'APPROVED').length) {
      out.push(
        call(
          'warn',
          r.id
            ? 'A team member already has approved leave on these dates. Approval needs a recorded exception.'
            : LEAVE_OVERLAP_MESSAGE,
        ),
      );
    } else if (overlaps(world, r, 'PENDING').length) {
      out.push(call('info', 'Another request from your team is pending for these dates.'));
    }
  }

  return out;
}

/** Non-info checks: the ones an approver must give a reason for. */
export const openChecks = (world: LeaveWorld, r: LeaveReq): PolicyCall[] =>
  checks(world, r).filter((c) => c.kind !== 'info');
