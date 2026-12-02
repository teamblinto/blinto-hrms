import type { Half, IsoDate, LeavePreview, LeaveType, PolicyCall, Urgency } from '@repo/types';

import { dayLabel, leaveTypeName, md } from '../format';
import { eachDay, isWeekend, workingDays } from '../time';
import { noApproval } from './auto-approval';
import { balance, balanceRow } from './balance';
import { checks, needsCert, sickFreeText, unpaidDays } from './checks';
import { notCounted, reqDays } from './days';
import { currentTrial, type LeaveReq, type LeaveWorld, personOf, trialOf, yearOf } from './world';

export interface LeaveForm {
  userId: string;
  type: LeaveType | null;
  half: Half | null;
  from: IsoDate | null;
  to: IsoDate | null;
  urgency: Urgency;
}

/** The form as an unsaved request applied today. */
export const formRequest = (
  world: LeaveWorld,
  d: LeaveForm & { type: LeaveType; from: IsoDate; to: IsoDate },
): LeaveReq => ({
  id: null,
  userId: d.userId,
  type: d.type,
  from: d.from,
  to: d.half ? d.from : d.to,
  half: d.half,
  urgency: d.urgency,
  status: 'DRAFT',
  appliedOn: world.today,
  seq: '',
  hasCertificate: false,
  excused: false,
  rules: null,
});

type Preview = Omit<LeavePreview, 'sendTo'>;

/**
 * `leaveCheck(d)` (leave.js:32-47) plus the form flags (`syncLeave`, app.js:132-143) and the
 * Leave summary data (leave.js:146-153). `sendTo` is the caller's (it needs the lead).
 */
export function leavePreview(world: LeaveWorld, d: LeaveForm): Preview {
  const empty: Preview = {
    strip: null,
    holidaysNote: '',
    calls: [],
    needsCertificate: false,
    hasDatesWarning: false,
    autoApproved: false,
    summary: null,
  };
  if (!d.from && !d.to) return empty;
  if (!d.from || !d.to) {
    return {
      ...empty,
      calls: [
        {
          kind: 'info',
          text: `Choose the ${d.from ? 'end' : 'start'} date to see how many leave days this is.`,
        },
      ],
    };
  }
  const to = d.half ? d.from : d.to;
  if (d.from > to) {
    return {
      ...empty,
      calls: [{ kind: 'bad', text: 'End date must be on or after the start date.' }],
      hasDatesWarning: true,
    };
  }

  const p = personOf(world, d.userId);
  const tr = trialOf(p);
  const days = eachDay(d.from, to);
  const hol = days.filter((x) => world.holidays.has(x));
  const wk = days.filter((x) => !world.holidays.has(x) && isWeekend(x)).length;
  const span = { from: d.from, to, half: d.half };
  const n = reqDays(span, world.holidays);
  const r = d.type ? formRequest(world, { ...d, type: d.type, from: d.from, to }) : null;
  const b = d.type ? balanceRow(balance(world, p.id, yearOf(d.from)), d.type) : undefined;
  const avail = b ? b.left - b.pending : 0;
  const unpaid = r ? unpaidDays(world, r, currentTrial(p), world.rules) : 0;
  const over = !!b && !tr && n > avail;
  const auto = r ? noApproval(world, r) : false;

  const calls: PolicyCall[] = [];
  if (!n)
    calls.push({
      kind: 'bad',
      text: 'All selected dates are weekends or public holidays. Choose at least one working day.',
    });
  if (over && b && d.type) {
    calls.push({
      kind: 'bad',
      text: `You selected ${dayLabel(n)}, but only ${dayLabel(Math.max(0, avail))} of ${leaveTypeName(d.type).toLowerCase()} leave ${avail === 1 ? 'is' : 'are'} available${b.pending ? `. Another ${dayLabel(b.pending)} ${b.pending === 1 ? 'is' : 'are'} pending` : ''}.`,
    });
  }
  if (auto) calls.push({ kind: 'ok', text: sickFreeText(world.rules.sickFree, d.type !== 'SICK') });
  const all = r ? checks(world, r) : [];
  if (n && r) calls.push(...all.filter((c) => c.kind !== 'bad'));

  return {
    strip: {
      daysSelected: days.length,
      weekendDays: wk,
      publicHolidays: hol.length,
      leaveDays: n,
      daysWithoutPay: unpaid,
      leftAfter: b ? (tr ? Math.max(0, avail - n) : avail - n) : null,
      leftAfterLabel:
        b && d.type ? (tr ? 'Paid left after' : `${leaveTypeName(d.type)} left after`) : '',
      overBalance: over,
    },
    holidaysNote: hol.length
      ? `Not counted: ${hol.map((x) => `${world.holidays.get(x) ?? ''} (${md(x)})`).join(', ')}.`
      : '',
    calls,
    needsCertificate: !!r && (r.type === 'SICK' || !!tr) && needsCert(r, world, world.rules),
    hasDatesWarning: calls.some((c) => c.kind === 'warn' || c.kind === 'bad'),
    autoApproved: auto,
    summary: r
      ? {
          days: n,
          breakdown: workingDays(d.from, to, world.holidays).map((date) => ({
            date,
            part: d.half ?? ('FULL' as const),
          })),
          notCounted: notCounted(span, world.holidays),
          checks: all,
        }
      : null,
  };
}
