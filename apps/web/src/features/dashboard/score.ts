import type { MonthKpis } from '@repo/types';

export type Part = readonly [cls: string, value: number, name: string];

/** Attendance score parts (home.js:42-44, §7.6.1): N/A before the first workday. */
export function attendanceScore(k: Pick<MonthKpis, 'scored' | 'scoredOk' | 'scoredLate'>) {
  const none = k.scored - k.scoredOk - k.scoredLate;
  const parts: Part[] = [
    ['c-blue', k.scoredOk, 'On time'],
    ['c-warn', k.scoredLate, 'Late'],
    ...(none > 0 ? [['c-bad', none, 'No record'] as const] : []),
  ];

  return {
    score: k.scored ? Math.round((k.scoredOk / k.scored) * 100) : ('N/A' as const),
    parts,
    total: k.scored || 1,
  };
}
