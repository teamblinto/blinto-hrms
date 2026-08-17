import { Card } from '@/components/ui/card';
import type { UpcomingEvent } from '@/data/types';

export interface UpcomingEventsCardProps {
  events: UpcomingEvent[];
  onViewCalendar: () => void;
  className?: string;
}

export function UpcomingEventsCard({
  className,
  events,
  onViewCalendar,
}: UpcomingEventsCardProps): React.JSX.Element {
  return (
    <Card className={className}>
      <div className="flex h-full flex-col gap-4 p-6">
        <h2 className="font-display text-2xl font-bold text-ink-800">Upcoming Events</h2>

        <ul className="flex flex-col gap-4">
          {events.map((event) => {
            const date = new Date(`${event.date}T00:00:00`);

            return (
              <li key={event.id} className="flex gap-4 rounded-lg border border-line-300 p-4">
                <time
                  dateTime={event.date}
                  className="flex size-12 shrink-0 flex-col items-center justify-center rounded-lg bg-warning-100 text-warning-900"
                >
                  <span className="text-[10px] font-bold uppercase">
                    {date.toLocaleDateString('en-US', { month: 'short' })}
                  </span>
                  <span className="text-base font-bold">{date.getDate()}</span>
                </time>
                <div className="min-w-0">
                  <p className="text-sm font-bold text-ink-800">{event.title}</p>
                  <p className="mt-1 text-sm text-ink-500">{event.description}</p>
                </div>
              </li>
            );
          })}
        </ul>

        <button
          type="button"
          onClick={onViewCalendar}
          className="mt-auto rounded-lg bg-surface-subtle py-4 text-base font-medium text-ink-700 transition-colors hover:bg-line-200"
        >
          View full calendar
        </button>
      </div>
    </Card>
  );
}
