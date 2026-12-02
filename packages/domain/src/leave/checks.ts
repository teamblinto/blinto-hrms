import {
  LEAVE_OVERLAP_MESSAGE,
  type LeaveRules,
  type LeaveType,
  type PolicyCall,
} from '@repo/types';

import { dayLabel, fmt, leaveTypeName, paidDays, period } from '../format';
import { daysBetween, eachDay, workingDays } from '../time';
import { balance, balanceRow } from './balance';
import { reqDays } from './days';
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
  world: Pick<LeaveWorld, 'holidays'>,
  rules: LeaveRules,
): boolean => isSick(r) && !!rules.sickCert && reqDays(r, world.holidays) >= rules.sickCert;

export const sickFreeText = (n: number, trial: boolean): string =>
  !n
    ? ''
    : n === 1
      ? `1 day ${trial ? 'off for sickness' : 'of sick leave'} does not need any approval.`
      : `Up to ${String(n)} days ${trial ? 'off for sickness' : 'of sick leave'} in a row do not need any approval.`;

export const sickCertText = (n: number): string =>
  !n
    ? ''
    : n === 1
      ? 'Sick leave needs a medical certificate.'
      : `${String(n)} or more sick days in a row need a medical certificate.`;

/** Days of a request that the trial allowance of `trialPeriod` does not cover (ui.js:56-60). */
export function unpaidDays(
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
    .reduce((n, q) => n + reqDays(q, world.holidays), 0);
  const n = reqDays(r, world.holidays);

  return Math.min(n, Math.max(0, used + n - rules.trial[trialPeriod.type]));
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
  const n = reqDays(r, world.holidays);
  const notice = daysBetween(r.appliedOn ?? world.today, r.from);
  const need = tr && r.type === 'CASUAL' ? 0 : noticeFor(rules, r.type);
  const name = leaveTypeName(r.type);

  if (need && notice < need) {
    out.push(
      call(
        'warn',
        `${name} leave normally needs ${String(need)} calendar days' notice. This gives ${String(Math.max(0, notice))}. HR will review it as an exception.`,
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
  if ((r.type === 'SICK' || tr) && needsCert(r, world, rules)) {
    out.push(call('warn', sickCertText(rules.sickCert)));
  }
  if (tr && r.type === 'CASUAL') {
    const u = unpaidDays(world, r, currentTrial(p), rules);
    if (u) {
      out.push(
        call(
          'warn',
          `${dayLabel(u)} ${u > 1 ? 'are' : 'is'} over the ${paidDays(rules.trial[tr])} for the ${period(tr)} period and will normally be leave without pay. HR checks for any other paid leave before deciding.`,
        ),
      );
    }
  }
  const b = tr ? undefined : balanceRow(balance(world, p.id, yearOf(r.from)), r.type);
  if (b) {
    const left = b.total - b.used - b.booked - (r.status === 'APPROVED' ? 0 : n);
    if (left < 0) {
      out.push(
        call(
          'bad',
          `This goes ${dayLabel(-left)} over the available balance. HR will review the options.`,
        ),
      );
    }
  }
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
