import type { ReactNode } from 'react';

import { cn } from '@/lib/cn';

export interface StatCardProps {
  label: string;
  value: ReactNode;
  /** Small line under the value — e.g. `In 12 days`. */
  footnote?: ReactNode;
  icon?: ReactNode;
  valueClassName?: string;
  className?: string;
}

export function StatCard({
  className,
  footnote,
  icon,
  label,
  value,
  valueClassName,
}: StatCardProps): React.JSX.Element {
  return (
    <div
      className={cn(
        'group rounded-2xl border border-line-300 bg-white p-6 shadow-card',
        // Metric tiles do lift, unlike ordinary cards: they sit in a row of three or four
        // at the top of a page, and the hover confirms which one the pointer is reading.
        'transition-all duration-200 ease-out hover:-translate-y-0.5 hover:border-brand-200 hover:shadow-card-hover',
        className,
      )}
    >
      <div className="flex items-start justify-between gap-4">
        <p className="text-xs font-semibold tracking-wider text-ink-400 uppercase">{label}</p>
        {icon ? (
          // The icon gets a tinted disc so it looks placed rather than dropped in, and
          // warms on hover along with the card.
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-500 transition-colors duration-200 group-hover:bg-brand-100">
            {icon}
          </span>
        ) : null}
      </div>
      <p
        className={cn(
          // `tabular-nums` so a counter ticking from 9 to 10 does not shift its own width.
          'mt-3 font-display text-4xl font-bold tracking-tight text-ink-900 tabular-nums',
          valueClassName,
        )}
      >
        {value}
      </p>
      {footnote ? <div className="mt-3 text-sm text-ink-400">{footnote}</div> : null}
    </div>
  );
}
