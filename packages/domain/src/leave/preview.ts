import type { Half, IsoDate, LeavePreview, LeaveType, PolicyCall, Urgency } from '@repo/types';

import { md } from '../format';
import { eachDay, isWeekend, workingDays } from '../time';
import { balance, balanceRow, splitOf, splitText } from './balance';
import { everyDay, typeName } from './categories';
import { checks, needsCert, unpaidDays } from './checks';
import { leaveDays, notCounted } from './days';
import { type LeaveReq, type LeaveWorld, personOf, trialOf, yearOf } from './world';

export interface LeaveForm {
  userId: string;
  type: LeaveType | null;
  half: Half | null;
  from: IsoDate | null;
  to: IsoDate | null;
  urgency: Urgency;
  hasAttachment?: boolean;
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
  hasCertificate: d.hasAttachment ?? false,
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
  const span = { type: d.type, from: d.from, to, half: d.half };
  const n = leaveDays(world, span);
  const r = d.type ? formRequest(world, { ...d, type: d.type, from: d.from, to }) : null;
  const b = d.type ? balanceRow(balance(world, p.id, yearOf(d.from)), d.type) : undefined;
  const avail = b ? b.left - b.pending : 0;
  const every = everyDay(world, d.type);
  const taken = r && !tr ? (splitOf(world, r)[r.type] ?? 0) : n;
  const all = r ? checks(world, r) : [];
  const calls: PolicyCall[] = n
    ? all.filter((c) => c.kind !== 'bad')
    : [
        {
          kind: 'bad',
          text: 'All selected dates are weekends or public holidays. Choose at least one working day.',
        },
      ];

  return {
    strip: {
      daysSelected: days.length,
      weekendDays: every ? null : wk,
      publicHolidays: every ? null : hol.length,
      leaveDays: n,
      daysWithoutPay: r ? unpaidDays(world, r) : 0,
      leftAfter: b ? Math.max(0, avail - taken) : null,
      leftAfterLabel:
        b && d.type ? (tr ? 'Paid left after' : `${typeName(world, d.type)} left after`) : '',
    },
    holidaysNote: every
      ? 'Every calendar day counts for this leave.'
      : hol.length
        ? `Not counted: ${hol.map((x) => `${world.holidays.get(x) ?? ''} (${md(x)})`).join(', ')}.`
        : '',
    calls,
    needsCertificate: !!r && (r.type === 'SICK' || !!tr) && needsCert(r, world, world.rules),
    hasDatesWarning: calls.some((c) => c.kind === 'warn' || c.kind === 'bad'),
    summary: r
      ? {
          days: n,
          splitText: splitText(world, r),
          breakdown: (every ? eachDay(d.from, to) : workingDays(d.from, to, world.holidays)).map(
            (date) => ({ date, part: d.half ?? ('FULL' as const) }),
          ),
          notCounted: notCounted(world, span),
          checks: all,
        }
      : null,
  };
}
