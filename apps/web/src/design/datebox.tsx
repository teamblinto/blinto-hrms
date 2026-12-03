import { fmt } from '@repo/domain';
import type { IsoDate } from '@repo/types';

/** `.datebox` (attendance.js:30): month abbreviation over the day number. */
export function Datebox({ date }: { date: IsoDate }): React.JSX.Element {
  return (
    <span className="datebox">
      {fmt(date, { month: 'short' })}
      <b>{Number(date.slice(8))}</b>
    </span>
  );
}
