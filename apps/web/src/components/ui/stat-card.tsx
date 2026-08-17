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
    <div className={cn('rounded-xl border border-line-400 bg-white p-6 shadow-card', className)}>
      <div className="flex items-start justify-between gap-4">
        <p className="text-sm font-medium tracking-wide text-ink-400 uppercase">{label}</p>
        {icon ? <span className="shrink-0">{icon}</span> : null}
      </div>
      <p className={cn('mt-3 font-display text-4xl font-bold text-ink-900', valueClassName)}>
        {value}
      </p>
      {footnote ? <div className="mt-3 text-sm text-ink-400">{footnote}</div> : null}
    </div>
  );
}
