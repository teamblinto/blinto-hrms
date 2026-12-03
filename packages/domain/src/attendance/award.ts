import type { AwardName, IsoDate, Minutes } from '@repo/types';

import { clock } from '../format';
import { type DayRecord, isLate } from './day-record';

export interface AwardCore {
  award: AwardName;
  late: number;
  over: boolean;
  gap: boolean;
  fixable: boolean;
  left: number;
  done: number;
}

/**
 * The month's award (award.js:9-17 with D3). `days` = every working day of the month,
 * ascending. Days up to today are judged; later days only feed `left`. For a closed month
 * pass a `today` after the month, so every day is judged and `left` is 0.
 */
export function awardState(input: {
  days: readonly DayRecord[];
  today: IsoDate;
  limit: number;
  /** canCorrect for a day of this person (only bad days are asked). */
  canCorrect?: (date: IsoDate) => boolean;
}): AwardCore {
  const { today, limit } = input;
  const judged = input.days.filter((d) => d.date <= today);
  const late = judged.filter((d) => isLate(d.status)).length;
  const over = judged.some((d) => d.status === 'bad');
  const gap = judged.some(
    (d) => d.date < today && d.status === 'none' && d.result !== 'NOT_EMPLOYED',
  );
  const employed = input.days.some((d) => d.result !== 'NOT_EMPLOYED');
  const fixable = judged.some((d) => d.status === 'bad' && (input.canCorrect?.(d.date) ?? false));
  const left = input.days.filter(
    (d) => d.date >= today && !(d.date === today && d.clockIn !== null) && d.status !== 'leave',
  ).length;
  const done = judged.filter((d) => d.clockIn !== null).length;
  // Someone not employed on any working day of the month has nothing to win.
  const award: AwardName =
    !employed || over || gap || late > limit
      ? 'NONE'
      : late === 0
        ? 'PERFECT_ATTENDANT'
        : 'TIME_CHAMPION';

  return { award, late, over, gap, fixable, left, done };
}

export const AWARD_LABEL: Record<AwardName, string> = {
  PERFECT_ATTENDANT: 'Perfect Attendant',
  TIME_CHAMPION: 'Time Champion',
  NONE: 'None',
};

const days = (n: number): string => (n === 1 ? '1 working day' : `${String(n)} working days`);

/** Card text by outcome (award.js:125-128, outcomes renamed per D3). */
export function awardText(
  s: AwardCore,
  limit: number,
  times: { onTimeBy: Minutes; latestBy: Minutes },
): string {
  const L = limit;
  const by = clock(times.onTimeBy);

  if (s.award === 'PERFECT_ATTENDANT')
    return s.left
      ? `No late arrivals this month. Arrive by ${by} for the next ${days(s.left)} to win.`
      : 'No late arrivals this month. Well done.';
  if (s.award === 'TIME_CHAMPION') {
    if (!s.left) return `You stayed within the ${String(L)} allowed. Well done.`;
    if (s.late < L)
      return `${String(s.late)} of ${String(L)} allowed late arrivals used. Arrive by ${by} to keep the ${L - s.late === 1 ? 'other one' : 'others'}.`;

    return `${L === 1 ? 'The allowed late arrival is' : L === 2 ? 'Both allowed late arrivals are' : `All ${String(L)} allowed late arrivals are`} used. Arrive by ${by} for the next ${days(s.left)} to win.`;
  }
  if (s.over)
    return `An arrival after ${clock(times.latestBy)} does not count as an allowed late arrival.${s.fixable ? ' If the time is wrong, request a correction.' : ' A new month starts fresh.'}`;
  if (s.gap) return 'A working day has no clock in. A new month starts fresh.';

  return `${String(s.late)} late ${s.late === 1 ? 'arrival' : 'arrivals'} this month. The limit is ${String(L)}. A new month starts fresh.`;
}

/** Card heading (award.js:135). */
export const awardHeading = (s: Pick<AwardCore, 'award' | 'left'>): string =>
  s.award === 'NONE'
    ? 'No award this month'
    : `${s.left ? 'You are on track for' : 'You won'} ${AWARD_LABEL[s.award]}`;

/** Time Champion tile rule (award.js:135). */
export const championRule = (L: number): string =>
  L
    ? `Up to ${String(L)} allowed late ${L === 1 ? 'arrival' : 'arrivals'}`
    : 'No late arrivals are allowed now';

/** Miss tile rule (award.js:134). */
export const missRule = (L: number): string =>
  `${L ? `More than ${String(L)} late ${L === 1 ? 'arrival' : 'arrivals'}` : 'A late arrival'}, or a missed day`;
