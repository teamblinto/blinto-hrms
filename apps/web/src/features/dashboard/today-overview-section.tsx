import { useState } from 'react';

import type { TodayOverview } from '@repo/types';

import { NeedsAttentionCard } from './needs-attention-card';
import { TeamTodayCard } from './team-today-card';
import { hasAttention, type TodayFilter } from './today-grouping';
import { TodaySummaryCards } from './today-summary-cards';

export interface TodayOverviewSectionProps {
  overview: TodayOverview;
}

/**
 * The four figures, the roster behind them, and today's exceptions.
 *
 * One component because the selection is shared: pressing a card narrows the roster, and the
 * only way those two can disagree is if the state lives somewhere they do not both read. The
 * figures and the list come from one payload for the same reason -- "12 present" above a list
 * of eleven is a failure this arrangement cannot produce.
 *
 * Needs Attention is left out entirely when there is nothing in it, rather than rendering a
 * panel that says so. A list of exceptions earns its place by being absent on a normal day.
 */
export function TodayOverviewSection({ overview }: TodayOverviewSectionProps): React.JSX.Element {
  const [filter, setFilter] = useState<TodayFilter>(null);
  const attention = hasAttention(overview.attention);

  return (
    <>
      <TodaySummaryCards
        counts={overview.counts}
        holidayName={overview.holidayName}
        selected={filter}
        onSelect={setFilter}
      />

      <div
        className={
          attention
            ? 'grid gap-4 sm:gap-6 xl:grid-cols-[minmax(0,1fr)_380px]'
            : 'grid gap-4 sm:gap-6'
        }
      >
        <TeamTodayCard
          members={overview.members}
          filter={filter}
          onClearFilter={() => {
            setFilter(null);
          }}
        />
        {attention ? <NeedsAttentionCard attention={overview.attention} /> : null}
      </div>
    </>
  );
}
