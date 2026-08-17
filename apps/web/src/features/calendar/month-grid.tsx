import type { CalendarEvent } from '@/data/types';
import { cn } from '@/lib/cn';

import { type CalendarCell, EVENT_KIND_CHIP, WEEKDAY_LABELS } from './calendar-utils';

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
    <div className="scrollbar-thin overflow-x-auto">
      <div className="min-w-[840px]">
        <div className="grid grid-cols-7 border-b border-line-300">
          {WEEKDAY_LABELS.map((weekday) => (
            <div key={weekday} className="px-4 py-3 text-center text-base text-ink-700">
              <abbr title={weekday} className="no-underline">
                <span className="hidden lg:inline">{weekday}</span>
                <span className="lg:hidden">{weekday.slice(0, 3)}</span>
              </abbr>
            </div>
          ))}
        </div>

        <div className="grid grid-cols-7">
          {cells.map((cell) => (
            <div
              key={cell.iso}
              className={cn(
                '-mt-px -ml-px min-h-[150px] p-2',
                cell.inCurrentMonth ? 'bg-white' : 'bg-surface-muted',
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
                  'mb-1 block rounded px-1 text-base',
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

              <ul className="flex flex-col gap-1">
                {cell.events.map((event) => (
                  <li key={event.id}>
                    <button
                      type="button"
                      onClick={() => onSelectEvent(event)}
                      className={cn(
                        'block w-full truncate rounded px-2 py-1 text-left text-xs font-medium',
                        EVENT_KIND_CHIP[event.kind],
                      )}
                      title={event.title}
                    >
                      {event.title}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
