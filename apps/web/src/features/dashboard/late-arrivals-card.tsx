import type { LateArrivalsToday } from '@repo/types';

import clockIcon from '@/assets/icons/clock.svg';
import { formatDuration, formatInstantTime } from '@/lib/format';
import { Avatar } from '@/components/ui/avatar';
import { Card } from '@/components/ui/card';
import { Icon } from '@/components/ui/icon';
import { cn } from '@/lib/cn';

export interface LateArrivalsCardProps {
  lateToday: LateArrivalsToday;
  className?: string;
}

/**
 * How loudly to state somebody's monthly tally.
 *
 * A single late morning is an ordinary thing and is stated plainly; a pattern is what a
 * manager needs to see. The thresholds are deliberately low — with about twenty working days
 * in a month, five late arrivals is a quarter of them.
 */
function tallyTone(days: number): string {
  if (days >= 5) return 'bg-danger-50 text-danger-700 ring-danger-500/20';
  if (days >= 3) return 'bg-warning-50 text-warning-600 ring-warning-500/25';

  return 'bg-surface-subtle text-ink-500 ring-line-300';
}

/**
 * Today's late arrivals, beside the workforce board.
 *
 * For HR and administrators. The server settles that by sending `lateToday` as null to
 * anybody else, so this panel is simply not rendered for them rather than being hidden from
 * them in the markup.
 *
 * The distinction it turns on: the board beside it says who is in right now, which is a
 * shared fact anybody may need in order to find a colleague, while this names people and
 * says how far past their own threshold each of them arrived — somebody's record, read by
 * the people whose job it is to act on it. An employee sees their own arrival, and their own
 * minutes, on Today's Status.
 *
 * The monthly count carries no stored state: it is counted from attendance records per
 * request, which is why it starts again at zero on the first of the month without anything
 * having to reset it.
 */
export function LateArrivalsCard({
  className,
  lateToday,
}: LateArrivalsCardProps): React.JSX.Element {
  const { items, monthLabel } = lateToday;

  return (
    <Card className={className}>
      <div className="flex h-full flex-col p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line-300 pb-4">
          <h2 className="flex items-center gap-2.5 font-display text-lg font-bold tracking-tight text-ink-800 sm:text-2xl">
            <Icon src={clockIcon} size={20} />
            Late Today
          </h2>
          <span
            className={cn(
              'rounded-full px-2.5 py-1 text-xs font-bold tabular-nums ring-1',
              items.length === 0
                ? 'bg-success-50 text-success-500 ring-success-500/25'
                : 'bg-warning-50 text-warning-600 ring-warning-500/25',
            )}
          >
            {items.length === 0 ? 'Nobody' : `${String(items.length)} late`}
          </span>
        </div>

        {items.length === 0 ? (
          // Worth stating rather than leaving blank: an empty panel looks like a panel that
          // failed to load, where "everyone on time" is the good news it actually is.
          <div className="flex flex-1 flex-col items-center justify-center gap-2 py-10 text-center">
            <span className="flex size-11 items-center justify-center rounded-2xl bg-success-50">
              <svg
                aria-hidden="true"
                viewBox="0 0 24 24"
                width={20}
                height={20}
                fill="none"
                stroke="currentColor"
                strokeWidth={2.2}
                strokeLinecap="round"
                strokeLinejoin="round"
                className="text-success-500"
              >
                <path d="m5 13 4 4L19 7" />
              </svg>
            </span>
            <p className="text-sm font-semibold text-ink-700">Everyone arrived on time</p>
            <p className="text-xs text-ink-400">Nobody has clocked in late today.</p>
          </div>
        ) : (
          <>
            {/*
              Scrolls rather than growing. On a bad morning this list is as long as the
              workforce, and the card is half of a two-up grid whose other half would be
              stretched to match.

              The footer below stays outside the scroll area, so the sentence explaining the
              counts cannot scroll away from the counts. A plain max-height for the same
              reason as the workforce board: it does not depend on how the row resolves its
              height. About five rows at 60px each, and one fewer on a phone, where the cards
              stack and a card's height is how far somebody scrolls to reach the next one.
            */}
            <ul className="scrollbar-thin -mr-2 mt-4 flex max-h-56 flex-col divide-y divide-line-200 overflow-y-auto pr-2 sm:max-h-72">
              {items.map((late) => (
                <li key={late.employee.id} className="flex items-center gap-3 py-3">
                  <Avatar
                    name={late.employee.fullName}
                    src={late.employee.avatarUrl ?? undefined}
                    size={36}
                  />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-ink-800">
                      {late.employee.fullName}
                    </p>
                    <p className="text-xs text-ink-400">
                      {/*
                        The arrival time and how far past the threshold it was. The lateness
                        matters more than the clock: "9:08 am" means nothing without knowing
                        the shift, while "18m late" is the same fact for everybody, whatever
                        their own hours are -- and past an hour it reads as "1h 20m late"
                        rather than as a minute count nobody divides in their head.
                      */}
                      {formatInstantTime(late.clockInAt)}
                      {late.minutesLate === null
                        ? ''
                        : ` · ${formatDuration(late.minutesLate)} late`}
                    </p>
                  </div>
                  <span
                    className={cn(
                      'shrink-0 rounded-full px-2.5 py-1 text-xs font-bold tabular-nums ring-1',
                      tallyTone(late.lateDaysThisMonth),
                    )}
                    title={`${String(late.lateDaysThisMonth)} late day${
                      late.lateDaysThisMonth === 1 ? '' : 's'
                    } in ${monthLabel}`}
                  >
                    {`${String(late.lateDaysThisMonth)}×`}
                  </span>
                </li>
              ))}
            </ul>

            {/* Names the month, because `3×` without it could mean any window. */}
            <p className="mt-auto border-t border-line-200 pt-3 text-xs text-ink-400">
              {`The count beside each name is their late days in ${monthLabel}. It starts again at zero next month.`}
            </p>
          </>
        )}
      </div>
    </Card>
  );
}
