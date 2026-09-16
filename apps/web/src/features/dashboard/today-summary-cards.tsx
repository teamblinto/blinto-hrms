import type { TodayCounts } from '@repo/types';

import { Card } from '@/components/ui/card';
import { cn } from '@/lib/cn';

import type { TodayFilter } from './today-grouping';

export interface TodaySummaryCardsProps {
  counts: TodayCounts;
  /** Named when today is a public holiday, which is why nobody is rostered. */
  holidayName: string | null;
  selected: TodayFilter;
  onSelect: (filter: TodayFilter) => void;
  className?: string;
}

interface Tile {
  filter: Exclude<TodayFilter, null>;
  label: string;
  value: string;
  footnote: string;
  /** The ring and text colour when this tile is the one selected. */
  accent: string;
  tone: string;
}

/**
 * The four figures at the top of an administrator's or HR's dashboard.
 *
 * Each is a button, because each is also the way into the list of people behind it. A number
 * on a dashboard that cannot be opened is a number somebody has to go and reconstruct
 * elsewhere -- "five did not check in" is only useful once you know which five.
 *
 * Late is deliberately worded "of the N present" rather than left to stand alone. It is a
 * subset of the present, not a fourth slice of the workforce, and four figures side by side
 * invite being added up: without the wording, 12 present + 3 away + 2 late + 5 missing reads
 * as 22 people in a company of 20.
 */
export function TodaySummaryCards({
  className,
  counts,
  holidayName,
  onSelect,
  selected,
}: TodaySummaryCardsProps): React.JSX.Element {
  const nobodyExpected = counts.expected === 0 && counts.present === 0;

  const tiles: Tile[] = [
    {
      accent: 'ring-brand-400 bg-brand-50/60',
      filter: 'PRESENT',
      footnote: `${String(counts.stillIn)} still in · ${String(counts.left)} left for the day`,
      label: 'Present today',
      tone: 'text-brand-600',
      value: `${String(counts.present)} / ${String(counts.expected)}`,
    },
    {
      accent: 'ring-warning-400 bg-warning-50/60',
      filter: 'ON_LEAVE',
      footnote: counts.onLeave === 1 ? 'approved leave' : 'on approved leave',
      label: 'On leave',
      tone: 'text-warning-600',
      value: String(counts.onLeave),
    },
    {
      accent: 'ring-danger-400 bg-danger-50/60',
      filter: 'LATE',
      // The subset, said out loud. See the note above.
      footnote: `of the ${String(counts.present)} present`,
      label: 'Late today',
      tone: 'text-danger-500',
      value: String(counts.late),
    },
    {
      accent: 'ring-ink-400 bg-ink-50',
      filter: 'NOT_CHECKED_IN',
      footnote: counts.expected === 0 ? 'nobody expected' : 'of those expected to work',
      label: 'Not checked in',
      tone: 'text-ink-800',
      value: String(counts.notCheckedIn),
    },
  ];

  return (
    <div className={cn('flex flex-col gap-3', className)}>
      {nobodyExpected ? (
        <p className="text-sm text-ink-500">
          {holidayName ? `Nobody is rostered today — ${holidayName}.` : 'Nobody is rostered today.'}
        </p>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {tiles.map((tile) => {
          const active = selected === tile.filter;

          return (
            <Card key={tile.filter} className="p-0">
              <button
                type="button"
                aria-pressed={active}
                onClick={() => {
                  // A second press clears it, so the same control that narrows the roster
                  // widens it again -- there is no separate "show all" to hunt for.
                  onSelect(active ? null : tile.filter);
                }}
                className={cn(
                  'flex w-full flex-col gap-1 rounded-2xl p-5 text-left transition-all duration-200 ease-out',
                  'hover:bg-ink-50 focus-visible:ring-2 focus-visible:ring-brand-400 focus-visible:outline-none',
                  active && `ring-2 ${tile.accent}`,
                )}
              >
                <span className="text-xs font-semibold tracking-wide text-ink-400 uppercase">
                  {tile.label}
                </span>
                <span
                  className={cn(
                    'font-display text-3xl leading-tight font-semibold tabular-nums',
                    tile.tone,
                  )}
                >
                  {tile.value}
                </span>
                <span className="text-xs text-ink-500">{tile.footnote}</span>
              </button>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
