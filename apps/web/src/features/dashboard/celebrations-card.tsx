import { useNavigate } from 'react-router-dom';

import { ROUTES } from '@/app/navigation';
import { Avatar } from '@/components/ui/avatar';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/states';
import { useCalendarEntries } from '@/data/queries';
import type { CalendarEvent } from '@/data/types';
import { cn } from '@/lib/cn';
import { formatShortDate } from '@/lib/format';

/** How far ahead to look. Two months is enough to have something to show most weeks. */
const HORIZON_DAYS = 60;

/** How many upcoming entries fit under the featured one before the panel gets tall. */
const UPCOMING_COUNT = 3;

/**
 * `YYYY-MM-DD` for a date, read in the reader's own timezone.
 *
 * Assembled from the local parts rather than sliced off `toISOString`, which reports UTC:
 * anywhere east of Greenwich, an evening "today" would be sent to the server as tomorrow,
 * and the anniversary happening today would drop off the front of the range.
 */
function isoDay(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');

  return `${String(date.getFullYear())}-${month}-${day}`;
}

/** `Today, December 20` for today, `December 20` otherwise. */
function whenLabel(date: string, today: string): string {
  const label = new Date(`${date}T12:00:00Z`).toLocaleDateString('en-US', {
    day: 'numeric',
    month: 'long',
  });

  return date === today ? `Today, ${label}` : label;
}

export interface CelebrationsCardProps {
  className?: string;
}

/**
 * The design's birthdays panel, filled with work anniversaries.
 *
 * Birthdays cannot be shown honestly: there is no date of birth anywhere in the schema —
 * `users` holds a joining date and nothing else — so a birthday list would either be invented
 * or would need a new column, a way for people to enter one, and a decision about who may see
 * it. Anniversaries are the same shape of fact, already computed by the calendar from
 * `joined_on`, and already visible to everyone there.
 *
 * The design's "Wish" button is left out for the same reason: there is nothing behind it. A
 * button that acknowledges a click and does nothing is worse than its absence, and the
 * anniversary is on the shared calendar where a colleague can act on it.
 */
export function CelebrationsCard({ className }: CelebrationsCardProps): React.JSX.Element {
  const navigate = useNavigate();
  const now = new Date();
  const today = isoDay(now);
  // Day arithmetic through the Date constructor, which rolls month and year ends for us.
  const horizon = isoDay(new Date(now.getFullYear(), now.getMonth(), now.getDate() + HORIZON_DAYS));

  const { data, isPending } = useCalendarEntries(today, horizon);

  const anniversaries = (data ?? [])
    .filter((entry) => entry.kind === 'anniversary')
    .sort((left, right) => left.date.localeCompare(right.date));

  const [featured, ...rest] = anniversaries;
  const upcoming = rest.slice(0, UPCOMING_COUNT);

  return (
    <Card className={cn('flex flex-col overflow-hidden py-4', className)}>
      {anniversaries.length === 0 && !isPending ? (
        <EmptyState
          title="No anniversaries coming up"
          description="Work anniversaries for the next two months appear here."
        />
      ) : null}

      {featured ? (
        <div className="flex flex-col px-4">
          <p className="pb-2 text-sm font-medium text-ink-500">
            {featured.date === today ? 'Today' : 'Next up'}
          </p>

          {/*
            The featured entry gets the tinted card the design gives the day's birthday. It is
            one item, so it can afford the height, and it is what makes the panel read as a
            celebration rather than as another list.
          */}
          <button
            type="button"
            onClick={() => void navigate(ROUTES.calendar)}
            className="group flex items-center gap-4 rounded-xl bg-brand-50 p-4 text-left transition-colors duration-200 hover:bg-brand-100"
          >
            <Avatar
              name={featured.person?.name ?? featured.title}
              src={featured.person?.avatarUrl}
              size={48}
              className="shrink-0"
            />
            <div className="min-w-0 flex-1">
              <p className="truncate text-lg font-semibold text-ink-900">
                {featured.person?.name ?? featured.title}
              </p>
              <p className="truncate text-sm text-ink-500">{whenLabel(featured.date, today)}</p>
              <p className="mt-1 truncate text-xs text-ink-400">{featured.title}</p>
            </div>
            <span aria-hidden="true" className="shrink-0 text-2xl">
              🎉
            </span>
          </button>
        </div>
      ) : null}

      {upcoming.length > 0 ? (
        <div className="mt-2 flex flex-col px-4">
          <p className="py-2 text-sm font-medium text-ink-500">Coming up</p>
          <ul className="flex flex-col gap-2">
            {upcoming.map((entry) => (
              <li key={entry.id}>
                <UpcomingRow
                  entry={entry}
                  today={today}
                  onOpen={() => void navigate(ROUTES.calendar)}
                />
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </Card>
  );
}

interface UpcomingRowProps {
  entry: CalendarEvent;
  today: string;
  onOpen: () => void;
}

function UpcomingRow({ entry, onOpen, today }: UpcomingRowProps): React.JSX.Element {
  return (
    <button
      type="button"
      onClick={onOpen}
      className="flex w-full items-center gap-3 rounded-xl border border-line-200 p-3 text-left transition-colors duration-200 hover:border-brand-200"
    >
      <Avatar
        name={entry.person?.name ?? entry.title}
        src={entry.person?.avatarUrl}
        size={36}
        className="shrink-0"
      />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium text-ink-900">
          {entry.person?.name ?? entry.title}
        </p>
        <p className="truncate text-xs text-ink-400">{whenLabel(entry.date, today)}</p>
      </div>
      <span className="shrink-0 text-xs text-ink-400">{formatShortDate(entry.date)}</span>
    </button>
  );
}
