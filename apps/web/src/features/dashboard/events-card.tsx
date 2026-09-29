import { useNavigate } from 'react-router-dom';

import { ROUTES } from '@/app/navigation';
import { Card } from '@/components/ui/card';
import { EnumBadge } from '@/components/ui/enum-badge';
import { EmptyState } from '@/components/ui/states';
import { useCompanyEvents } from '@/data/queries';
import { cn } from '@/lib/cn';
import { formatDaySpan } from '@/lib/lifecycle';

/** How many fit the panel beside the announcements without making it the taller of the two. */
const FEED_SIZE = 3;

/** Only what is not over yet: the server filters, so a past event never reaches this card. */
const ACTIVE = ['CURRENT', 'UPCOMING'] as const;

export interface EventsCardProps {
  className?: string;
}

/**
 * Company events happening now or coming up, soonest first.
 *
 * Past events are left to the All Events page, which is where the dashboard sends anyone
 * looking for one. The date tile reads the event's own calendar day, never an instant, so it
 * does not drift a day for a reader in another timezone.
 */
export function EventsCard({ className }: EventsCardProps): React.JSX.Element {
  const navigate = useNavigate();
  const { data, isPending } = useCompanyEvents(1, FEED_SIZE, ACTIVE);
  const events = data?.items ?? [];

  return (
    <Card className={cn('flex flex-col overflow-hidden', className)}>
      <div className="flex items-start justify-between gap-4 p-5">
        <div className="min-w-0">
          <h2 className="font-display text-xl leading-tight font-semibold tracking-tight text-ink-900 sm:text-2xl">
            Upcoming Events
          </h2>
          <p className="mt-1 text-sm text-ink-500">Company events happening now and next</p>
        </div>
        <button
          type="button"
          onClick={() => void navigate(ROUTES.events)}
          className="shrink-0 rounded-lg border border-line-200 bg-white px-2.5 py-1.5 text-sm font-medium text-ink-500 shadow-card transition-all duration-200 ease-out hover:border-brand-200 hover:text-brand-600"
        >
          View All Events
        </button>
      </div>

      {events.length === 0 && !isPending ? (
        <EmptyState
          title="No events coming up"
          description="Events added to the calendar appear here. Past ones are under View All Events."
        />
      ) : (
        <ul className="flex flex-col gap-3 px-5 pb-5">
          {events.map((event) => {
            const day = new Date(`${event.startDate}T12:00:00Z`);

            return (
              <li key={event.id}>
                <button
                  type="button"
                  onClick={() => void navigate(ROUTES.events)}
                  className="flex w-full gap-4 rounded-lg border border-line-300 p-3 text-left transition-colors duration-200 hover:border-brand-200"
                >
                  <time
                    dateTime={event.startDate}
                    className="flex size-12 shrink-0 flex-col items-center justify-center rounded-lg bg-warning-100 text-warning-900"
                  >
                    <span className="text-[10px] font-bold uppercase">
                      {day.toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' })}
                    </span>
                    <span className="text-base font-bold">{day.getUTCDate()}</span>
                  </time>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-bold text-ink-800">{event.title}</p>
                    <p className="mt-1 truncate text-xs text-ink-500">
                      {formatDaySpan(event.startDate, event.endDate)}
                      {event.location ? ` · ${event.location}` : ''}
                    </p>
                  </div>
                  <EnumBadge value={event.lifecycle} className="self-start" />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}
