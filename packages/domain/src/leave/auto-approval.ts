import type { IsoDate } from '@repo/types';

import { addDays, isOff, workingDays } from '../time';
import { balance, balanceRow } from './balance';
import { isSick } from './checks';
import { reqDays } from './days';
import {
  isLive,
  type LeaveReq,
  type LeaveWorld,
  personOf,
  requestsOf,
  trialOf,
  yearOf,
} from './world';

const RUN_CAP = 60;

/**
 * `noApproval` (ui.js:67-76): short sick leave needs no approval. Days next to another sick
 * leave (stepping over off days) count together. On a trial it is Casual with Sickness.
 */
export function noApproval(world: LeaveWorld, d: LeaveReq): boolean {
  const p = personOf(world, d.userId);
  const tr = trialOf(p);
  const n = reqDays(d, world.holidays);
  const rules = world.rules;

  if (
    !(tr ? d.type === 'CASUAL' && d.urgency === 'SICKNESS' : d.type === 'SICK') ||
    !n ||
    n > rules.sickFree
  ) {
    return false;
  }
  const b = balanceRow(balance(world, p.id, yearOf(d.from)), d.type);
  if (!b || b.left - b.pending < n) return false;

  const others = requestsOf(world, d.userId).filter(
    (q) => q.id !== d.id && isSick(q) && isLive(q.status),
  );
  const sick = (x: IsoDate): boolean => others.some((q) => x >= q.from && x <= q.to);
  const mine = workingDays(d.from, d.to, world.holidays);
  const step = (x: IsoDate, k: number): IsoDate => {
    let y = x;
    do y = addDays(y, k);
    while (isOff(y, world.holidays));
    return y;
  };

  if (mine.some(sick)) return false;
  const run = (start: IsoDate, k: number): number => {
    let c = 0;
    let x = start;
    while (c < RUN_CAP && sick((x = step(x, k)))) c++;
    return c;
  };
  const first = mine[0];
  const last = mine[mine.length - 1];
  if (first === undefined || last === undefined) return false;

  return n + run(first, -1) + run(last, 1) <= rules.sickFree;
}
