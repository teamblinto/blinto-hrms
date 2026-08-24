import type { CalendarEvent } from '@/data/types';
import { cn } from '@/lib/cn';

import {
  type CalendarCell,
  readableTextOn,
  splitDayEntries,
  WEEKDAY_LABELS,
} from './calendar-utils';

export interface MonthGridProps {
  cells: CalendarCell[];
  selectedDate: string | null;
  onSelectDate: (iso: string) => void;
  onSelectEvent: (event: CalendarEvent) => void;
}

export function MonthGrid({
  cells,
  onSelectDate,
  onSelectEvent,
  selectedDate,
}: MonthGridProps): React.JSX.Element {
  return (
    // No minimum width below `md`.
    //
    // A month is seven columns whatever the screen, and a phone cannot show 840px of them,
    // so the grid shrinks to the viewport instead of scrolling sideways: a calendar you have
    // to swipe horizontally to see Thursday is not a calendar. What gives way is the detail
    // inside each cell -- shorter day names, smaller cells, and event chips that become
    // coloured dots -- rather than the shape of the month.
    <div className="scrollbar-thin overflow-x-auto">
      <div className="min-w-0 md:min-w-[840px]">
        <div className="grid grid-cols-7 border-b border-line-300">
          {WEEKDAY_LABELS.map((weekday) => (
            <div
              key={weekday}
              className="px-1 py-2.5 text-center text-[11px] font-semibold tracking-wide text-ink-500 uppercase sm:px-4 sm:py-3 sm:text-base sm:font-normal sm:tracking-normal sm:normal-case sm:text-ink-700"
            >
              <abbr title={weekday} className="no-underline">
                <span className="hidden lg:inline">{weekday}</span>
                {/* One letter on a phone: three still wrap at 48px of column. */}
                <span className="hidden sm:inline lg:hidden">{weekday.slice(0, 3)}</span>
                <span className="sm:hidden">{weekday.slice(0, 1)}</span>
              </abbr>
            </div>
          ))}
        </div>

        <div className="grid grid-cols-7">
          {cells.map((cell) => {
            const { chips, isNonWorkingDay } = splitDayEntries(cell.events);

            return (
              <div
                key={cell.iso}
                /*
                 * A non-working day is shaded rather than chipped. The weekend moves when the
                 * policy does, so which columns are shaded is data, not a fixed pair of
                 * columns -- and in the month a policy changes, the shading moves partway
                 * down the grid, which is correct.
                 */
                className={cn(
                  '-mt-px -ml-px min-h-20 p-1 sm:min-h-[110px] sm:p-2 lg:min-h-[150px]',
                  cell.inCurrentMonth
                    ? isNonWorkingDay
                      ? 'bg-surface-subtle'
                      : 'bg-white'
                    : 'bg-surface-muted',
                  // One border declaration only: mixing `border`/`border-2` leaves
                  // the winner up to stylesheet order rather than source order.
                  selectedDate === cell.iso
                    ? 'relative z-10 border-2 border-brand-500'
                    : 'border border-line-300',
                )}
              >
                <button
                  type="button"
                  onClick={() => onSelectDate(cell.iso)}
                  aria-pressed={selectedDate === cell.iso}
                  className={cn(
                    'mb-1 block rounded px-0.5 text-xs sm:px-1 sm:text-base',
                    cell.inCurrentMonth ? 'text-ink-800' : 'text-ink-400',
                  )}
                >
                  <span className="sr-only">
                    {cell.date.toLocaleDateString('en-US', {
                      day: 'numeric',
                      month: 'long',
                      year: 'numeric',
                    })}
                  </span>
                  <span aria-hidden="true">{cell.date.getDate()}</span>
                </button>

                {/*
                Chips on a real screen, dots on a phone. A 48px column cannot hold "Strategy
                Meeting" in any legible form, so below `sm` each entry becomes a coloured dot
                -- still tappable, still opening the same dialog, and it says "something is
                happening here" without pretending to say what.
              */}
                <ul className="flex flex-wrap gap-1 sm:flex-col">
                  {chips.map((event) => (
                    <li key={event.id}>
                      <button
                        type="button"
                        onClick={() => onSelectEvent(event)}
                        className="block size-2 rounded-full sm:size-auto sm:w-full sm:truncate sm:rounded sm:px-2 sm:py-1 sm:text-left sm:text-xs sm:font-medium"
                        // Inline because the fill is data: a leave type's colour is
                        // configurable, so it cannot be a compiled Tailwind class.
                        style={{ backgroundColor: event.color, color: readableTextOn(event.color) }}
                        title={event.title}
                      >
                        <span className="hidden sm:inline">{event.title}</span>
                        <span className="sr-only sm:hidden">{event.title}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
