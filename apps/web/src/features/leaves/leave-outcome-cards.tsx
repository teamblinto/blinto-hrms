import type { LeaveOutcome, LeaveRequestSummary } from '@repo/types';

import { cn } from '@/lib/cn';

/**
 * The outcomes as cards, in the order a request travels through them.
 *
 * Named for what happened rather than for the column it is stored in: "Approved by HR" and
 * "Auto approved" are both `APPROVED` in the database, and "Withdrawn" and "Cancelled" are
 * both `CANCELLED`, but somebody reading a history is asking two different questions about
 * each pair. The server counts and filters by exactly these names, so a card's number and
 * the rows it opens cannot disagree.
 */
const CARDS: { outcome: LeaveOutcome; label: string; hint: string }[] = [
  { outcome: 'PENDING', label: 'Pending', hint: 'Waiting for a decision' },
  { outcome: 'AUTO_APPROVED', label: 'Auto approved', hint: 'Granted by the notice policy' },
  { outcome: 'APPROVED', label: 'Approved by HR', hint: 'Somebody agreed to it' },
  { outcome: 'REJECTED', label: 'Rejected', hint: 'Declined, with a reason' },
  { outcome: 'CANCELLED', label: 'Cancelled', hint: 'Granted, then called off' },
  { outcome: 'WITHDRAWN', label: 'Withdrawn', hint: 'Taken back before it was decided' },
];

export interface LeaveOutcomeCardsProps {
  /** The counts, or undefined while they are still being fetched. */
  summary: LeaveRequestSummary | undefined;
  /** The card currently chosen, or '' for All. */
  selected: LeaveOutcome | '';
  onSelect: (outcome: LeaveOutcome | '') => void;
}

function cardClass(active: boolean): string {
  return cn(
    'flex flex-col gap-0.5 rounded-xl border p-3 text-left transition-all duration-200 ease-out',
    'focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:outline-none',
    active
      ? 'border-brand-500 bg-brand-50 shadow-brand'
      : 'border-line-300 bg-white hover:border-brand-300 hover:bg-surface-subtle',
  );
}

/**
 * What the filtered history is made of, and a way into each part of it.
 *
 * The cards are a filter, not a summary that happens to be clickable: choosing one narrows
 * the table below to exactly the requests it counted. The counts stay put when a card is
 * chosen -- each is computed under the other filters but not under the chosen outcome --
 * because a row of cards that all read zero except the one you pressed tells you nothing
 * about where to go next.
 */
export function LeaveOutcomeCards({
  onSelect,
  selected,
  summary,
}: LeaveOutcomeCardsProps): React.JSX.Element {
  return (
    <div
      role="group"
      aria-label="Filter by what became of the request"
      className="grid grid-cols-2 gap-3 sm:grid-cols-4 xl:grid-cols-7"
    >
      <button
        type="button"
        aria-pressed={selected === ''}
        className={cardClass(selected === '')}
        onClick={() => {
          onSelect('');
        }}
      >
        <span className="text-2xl font-bold text-ink-900 tabular-nums">
          {summary ? summary.total : '—'}
        </span>
        <span className="text-sm font-semibold text-ink-800">All</span>
        <span className="text-xs text-ink-400">Everything the filters match</span>
      </button>

      {CARDS.map((card) => (
        <button
          key={card.outcome}
          type="button"
          aria-pressed={selected === card.outcome}
          className={cardClass(selected === card.outcome)}
          onClick={() => {
            // Pressing the chosen card again clears it, so the row is its own way back to All.
            onSelect(selected === card.outcome ? '' : card.outcome);
          }}
        >
          <span className="text-2xl font-bold text-ink-900 tabular-nums">
            {summary ? summary.byOutcome[card.outcome] : '—'}
          </span>
          <span className="text-sm font-semibold text-ink-800">{card.label}</span>
          <span className="text-xs text-ink-400">{card.hint}</span>
        </button>
      ))}
    </div>
  );
}
