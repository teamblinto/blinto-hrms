import type { IsoDate, LeaveScoreValue } from '@repo/types';

import { dayLabel, paidDays, period } from '../format';
import { daysBetween, workingDays } from '../time';
import { isBalanceType, openingOf, yearTotal } from './balance';
import { monthName, monthsOf, needsCert, noticeFor, sickCertText, unpaidDays } from './checks';
import { reqDays } from './days';
import {
  appliedBefore,
  isLive,
  type LeaveReq,
  type LeaveWorld,
  personOf,
  requestsOf,
  trialPeriodAt,
  yearOf,
} from './world';

/**
 * Scored policy breaks (home.js:22-36): rules the employee controls, judged with the rules the
 * request was decided under and only against requests applied before it. Team overlap is not
 * a break.
 */
export function policyBreaks(world: LeaveWorld, r: LeaveReq): string[] {
  const ru = r.rules ?? world.rules;
  const p = personOf(world, r.userId);
  const tt = trialPeriodAt(p, r.from);
  const out: string[] = [];
  const n = reqDays(r, world.holidays);
  const need = tt && r.type === 'CASUAL' ? 0 : noticeFor(ru, r.type);
  const notice = daysBetween(r.appliedOn ?? world.today, r.from);
  const before = requestsOf(world, r.userId).filter(
    (q) => q.id !== r.id && q.type === r.type && isLive(q.status) && appliedBefore(q, r),
  );

  if (need && notice < need) {
    out.push(
      `Applied ${notice < 0 ? 'after the leave started' : `${dayLabel(notice)} before`}. Policy asks for ${String(need)} days.`,
    );
  }
  if (r.type === 'ANNUAL' && n > ru.maxAnnualAtOnce) {
    out.push(`${String(n)} working days at once. The limit is ${String(ru.maxAnnualAtOnce)}.`);
  }
  if (r.type === 'CASUAL') {
    if (n >= ru.maxCasualInRow) {
      out.push(`${String(n)} casual days in a row. The limit is ${String(ru.maxCasualInRow - 1)}.`);
    }
    if (!tt) {
      const m = new Map<string, number>();
      for (const q of [...before, r]) {
        for (const d of workingDays(q.from, q.to, world.holidays)) {
          m.set(d.slice(0, 7), (m.get(d.slice(0, 7)) ?? 0) + (q.half ? 0.5 : 1));
        }
      }
      for (const k of monthsOf(r)) {
        const v = m.get(k) ?? 0;
        if (v > ru.maxCasualPerMonth) {
          out.push(
            `${String(v)} casual days in ${monthName(k)}. The limit is ${String(ru.maxCasualPerMonth)}.`,
          );
        }
      }
    }
  }
  if (r.type === 'SICK' && needsCert(r, world, ru) && !r.hasCertificate) {
    out.push(`No medical certificate. ${sickCertText(ru.sickCert)}`);
  }
  if (tt) {
    const u = unpaidDays(world, r, tt, ru);
    if (u)
      out.push(
        `${dayLabel(u)} over the ${paidDays(ru.trial[tt.type])} for the ${period(tt.type)} period.`,
      );
    return out;
  }
  if (isBalanceType(r.type)) {
    const year = yearOf(r.from);
    const total = yearTotal(world, p, year, r.type, ru);
    const used =
      (openingOf(world, p.id, year, r.type)?.openingUsedDays ?? 0) +
      before
        .filter((q) => q.from.slice(0, 4) === r.from.slice(0, 4))
        .reduce((x, q) => x + reqDays(q, world.holidays), 0);
    if (total && used + n > total)
      out.push(`${dayLabel(used + n - total)} over the yearly balance.`);
  }

  return out;
}

/** Requests of a person that count for the leave score in [from, to] by applied date. */
export const scoredRequests = (
  world: LeaveWorld,
  userId: string,
  from: IsoDate,
  to: IsoDate,
): LeaveReq[] =>
  requestsOf(world, userId).filter(
    (r) =>
      r.status !== 'WITHDRAWN' && r.appliedOn !== null && r.appliedOn >= from && r.appliedOn <= to,
  );

/** Leave score (home.js:38-41): share of the year's requests that followed policy. */
export function leaveScore(world: LeaveWorld, userId: string, year: number): LeaveScoreValue {
  const reqs = scoredRequests(world, userId, `${String(year)}-01-01`, `${String(year)}-12-31`);
  const broke = reqs.filter((r) => !r.excused && policyBreaks(world, r).length > 0).length;
  const good = reqs.length - broke;

  return {
    score: reqs.length ? Math.round((good / reqs.length) * 100) : null,
    good,
    broke,
    total: reqs.length,
  };
}
