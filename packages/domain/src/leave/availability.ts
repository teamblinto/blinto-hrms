import type { IsoDate, LeaveStatus, PolicyCall } from '@repo/types';

import { fmt, range } from '../format';
import { workingDays } from '../time';
import { isPendingStatus, type LeaveReq, type LeaveWorld, personOf, requestsOf } from './world';

export interface AvailabilityLine {
  personId: string;
  state: 'ON_LEAVE' | 'PENDING' | 'AVAILABLE';
  detail: string;
}

export interface Availability {
  title: string;
  summary: PolicyCall;
  rows: AvailabilityLine[];
}

/** Who else in the team is away on the requested dates (leave.js:94-109). */
export function teamAvailability(world: LeaveWorld, r: LeaveReq): Availability {
  const days = workingDays(r.from, r.to, world.holidays);
  const dept = personOf(world, r.userId).departmentId;
  const team = dept
    ? [...world.people.values()].filter(
        (p) => p.active && p.departmentId === dept && p.id !== r.userId,
      )
    : [];
  const rows = team
    .map((p) => {
      const mine = (st: (s: LeaveStatus) => boolean): LeaveReq[] =>
        requestsOf(world, p.id).filter(
          (q) =>
            st(q.status) &&
            q.to >= r.from &&
            q.from <= r.to &&
            !(r.half && q.half && r.half !== q.half),
        );
      const ok = mine((s) => s === 'APPROVED');
      const pe = mine(isPendingStatus);
      const hit = (l: LeaveReq[]): IsoDate[] =>
        days.filter((d) => l.some((q) => d >= q.from && d <= q.to));

      return { p, ok, pe, a: hit(ok), b: hit(pe) };
    })
    .sort(
      (x, y) =>
        y.a.length - x.a.length || y.b.length - x.b.length || x.p.name.localeCompare(y.p.name),
    );
  const off = rows.filter((x) => x.a.length);
  const maybe = rows.filter((x) => !x.a.length && x.b.length);
  const names = (l: typeof rows): string => l.map((x) => x.p.name).join(', ');
  const of = (n: number): string =>
    days.length === 1 ? '' : `, ${String(n)} of ${String(days.length)} days`;
  const when = days.length === 1 ? fmt(r.from) : range(r);
  const summary: PolicyCall = !team.length
    ? { kind: 'info', text: 'There is nobody else in this team.' }
    : off.length
      ? {
          kind: 'warn',
          text: `${String(off.length)} of ${String(team.length)} team members ${off.length === 1 ? 'is' : 'are'} on leave on these dates: ${names(off)}.`,
        }
      : maybe.length
        ? {
            kind: 'info',
            text: `Nobody is on approved leave, but ${names(maybe)} also asked for these dates.`,
          }
        : {
            kind: 'ok',
            text: `Nobody else in the team is on leave. All ${String(team.length)} ${team.length === 1 ? 'member is' : 'members are'} available.`,
          };

  return {
    title: `Team availability, ${when}`,
    summary,
    rows: rows.map((x) => {
      const q = (x.a.length ? x.ok : x.pe)[0];
      return {
        personId: x.p.id,
        state: x.a.length ? 'ON_LEAVE' : x.b.length ? 'PENDING' : 'AVAILABLE',
        detail: q ? `${range(q)}${of((x.a.length ? x.a : x.b).length)}` : (x.p.jobTitle ?? ''),
      };
    }),
  };
}
