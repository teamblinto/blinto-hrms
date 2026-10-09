import type { Onboarding, OnboardingItem } from '@repo/types';

import { ProgressBar } from '@/components/ui/progress-bar';
import { cn } from '@/lib/cn';
import { formatMediumDate } from '@/lib/format';

/** What a line's state is called, for a screen reader and for the small print beside it. */
function stateLabel(item: OnboardingItem): string {
  switch (item.state) {
    case 'DONE':
      return 'Done';
    case 'NOT_APPLICABLE':
      return 'Not applicable';
    default:
      return 'To do';
  }
}

/** "Done Oct 3, 2026 · by Hana Rahman", or as much of it as is known. */
function doneDetail(item: OnboardingItem): string | null {
  if (item.state !== 'DONE') {
    return item.state === 'NOT_APPLICABLE' ? 'Not applicable' : null;
  }

  const parts = [item.completedAt ? `Done ${formatMediumDate(item.completedAt)}` : 'Done'];

  if (item.completedByName) {
    parts.push(`by ${item.completedByName}`);
  }

  return parts.join(' · ');
}

export interface OnboardingProgressProps {
  onboarding: Pick<Onboarding, 'doneCount' | 'totalCount'>;
  className?: string;
}

/** "3 of 5 done", with the bar under it. */
export function OnboardingProgress({
  className,
  onboarding,
}: OnboardingProgressProps): React.JSX.Element {
  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      <p className="text-sm font-semibold text-ink-700">
        {onboarding.doneCount} of {onboarding.totalCount} done
      </p>
      <ProgressBar
        value={onboarding.doneCount}
        max={onboarding.totalCount}
        accent="var(--color-success-500)"
        label="Onboarding progress"
      />
    </div>
  );
}

export interface OnboardingChecklistProps {
  items: OnboardingItem[];
  /** Renders a control at the end of a line -- a button the reader can act on. */
  renderAction?: (item: OnboardingItem) => React.ReactNode;
  className?: string;
}

/**
 * The checklist, line by line, with whatever is finished struck through.
 *
 * Struck through rather than removed: the point of the list is that a new joiner can see
 * the whole of what is asked of them, and what they have already done is part of that.
 * "Not applicable" is struck through too -- it is settled -- and says so in words, so it
 * cannot be read as done by somebody who did not do it.
 *
 * The state is in the text as well as the icon, for a screen reader and for anybody who
 * cannot tell a tick from a circle at a glance.
 */
export function OnboardingChecklist({
  className,
  items,
  renderAction,
}: OnboardingChecklistProps): React.JSX.Element {
  return (
    <ul className={cn('flex flex-col divide-y divide-line-200', className)}>
      {items.map((item) => {
        const settled = item.state !== 'PENDING';
        const detail = doneDetail(item);

        return (
          <li key={item.key} className="flex items-center gap-3 py-3 first:pt-0 last:pb-0">
            <StateIcon state={item.state} />
            <div className="min-w-0 flex-1">
              <p
                className={cn(
                  'text-sm font-medium wrap-break-word',
                  settled ? 'text-ink-400 line-through' : 'text-ink-800',
                )}
              >
                {item.label}
                <span className="sr-only"> — {stateLabel(item)}</span>
              </p>
              {detail ? (
                <p className="mt-0.5 text-xs text-ink-400" aria-hidden="true">
                  {detail}
                </p>
              ) : null}
            </div>
            {renderAction ? <div className="shrink-0">{renderAction(item)}</div> : null}
          </li>
        );
      })}
    </ul>
  );
}

function StateIcon({ state }: { state: OnboardingItem['state'] }): React.JSX.Element {
  if (state === 'DONE') {
    return (
      <span
        aria-hidden="true"
        className="flex size-6 shrink-0 items-center justify-center rounded-full bg-success-500 text-white"
      >
        <svg viewBox="0 0 20 20" width={14} height={14} fill="none" stroke="currentColor">
          <path
            d="m5 10.5 3.2 3L15 7"
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </span>
    );
  }

  if (state === 'NOT_APPLICABLE') {
    return (
      <span
        aria-hidden="true"
        className="flex size-6 shrink-0 items-center justify-center rounded-full bg-line-200 text-ink-400"
      >
        <svg viewBox="0 0 20 20" width={14} height={14} fill="none" stroke="currentColor">
          <path d="M6 10h8" strokeWidth={2} strokeLinecap="round" />
        </svg>
      </span>
    );
  }

  return (
    <span
      aria-hidden="true"
      className="size-6 shrink-0 rounded-full border-2 border-line-400 bg-white"
    />
  );
}
