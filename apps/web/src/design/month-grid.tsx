import type { IsoDate } from '@repo/types';
import type { ReactNode } from 'react';

import { cn } from '@/lib/cn';

import { monthWeeks } from './calendar-days';

const LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/**
 * Month calendar grid (`.cal`, screens.js:66-85, charts.js:62-70): Sunday-first weeks, each
 * day a `.d` cell with its number. `out` (other month) and `today` are set here; the caller
 * adds `off`, `hol`, `req` through `dayClass` and renders the rest of the cell.
 */
export function MonthGrid({
  month,
  today,
  weekdays = 'long',
  dayClass,
  renderDay,
}: {
  month: string;
  today: IsoDate;
  /** Header style: "Sunday" (company calendar) or "Sun" (leave calendars). */
  weekdays?: 'long' | 'short';
  dayClass?: (d: IsoDate) => string | false | undefined;
  renderDay?: (d: IsoDate) => ReactNode;
}): React.JSX.Element {
  return (
    <div className="cal">
      {(weekdays === 'long' ? LONG : SHORT).map((x) => (
        <div key={x} className="dow">
          {x}
        </div>
      ))}
      {monthWeeks(month).map((d) => (
        <div
          key={d}
          className={cn('d', dayClass?.(d), !d.startsWith(month) && 'out', d === today && 'today')}
        >
          <span>{Number(d.slice(8))}</span>
          {renderDay?.(d)}
        </div>
      ))}
    </div>
  );
}
