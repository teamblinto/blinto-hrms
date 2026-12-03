import { addDays } from '@repo/domain';
import type { IsoDate } from '@repo/types';

/** The Sunday-first weeks that cover a month (`YYYY-MM`). */
export function monthWeeks(month: string): IsoDate[] {
  const start = `${month}-01`;
  const [y = 0, m = 1] = month.split('-').map(Number);
  const end = addDays(new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10), -1);
  const first = addDays(start, -new Date(`${start}T00:00:00Z`).getUTCDay());
  const last = addDays(end, 6 - new Date(`${end}T00:00:00Z`).getUTCDay());
  const out: IsoDate[] = [];
  for (let d = first; d <= last; d = addDays(d, 1)) out.push(d);

  return out;
}
