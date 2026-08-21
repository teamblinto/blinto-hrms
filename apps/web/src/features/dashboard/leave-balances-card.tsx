import type { ReactNode } from 'react';

import { Card, CardHeader } from '@/components/ui/card';
import { ProgressBar } from '@/components/ui/progress-bar';
import type { LeaveBalance } from '@/data/types';

export interface LeaveBalancesCardProps {
  balances: LeaveBalance[];
  onViewAll?: () => void;
  /** Rendered below the bars — the CTA button or the days-remaining tiles. */
  footer?: ReactNode;
  className?: string;
}

export function LeaveBalancesCard({
  balances,
  className,
  footer,
  onViewAll,
}: LeaveBalancesCardProps): React.JSX.Element {
  return (
    <Card className={className}>
      <div className="flex h-full flex-col p-6">
        <CardHeader
          title="Leave Balances"
          action={
            onViewAll ? (
              <button
                type="button"
                onClick={onViewAll}
                className="text-xs font-bold text-brand-650 hover:underline"
              >
                View All
              </button>
            ) : null
          }
        />

        {balances.length === 0 ? (
          // No leave types configured yet, or none allocated to this employee. Stated
          // rather than left as an empty card, which reads as a panel that failed to load.
          <p className="flex flex-1 items-center justify-center py-8 text-center text-sm text-ink-400">
            No leave allocations yet. HR sets these up in Settings.
          </p>
        ) : (
          <ul className="mt-6 flex flex-col gap-4">
            {balances.map((balance) => (
              <li key={balance.kind} className="flex flex-col gap-1">
                <div className="flex items-end justify-between gap-4">
                  <span className="flex items-baseline gap-2 text-base text-ink-700">
                    {balance.label}
                    {balance.pending ? (
                      // Awaiting approval, so not yet deducted -- shown so the employee can
                      // see the request is in flight rather than wondering if it was lost.
                      <span className="text-xs font-semibold text-warning-600">
                        {`${String(balance.pending)} pending`}
                      </span>
                    ) : null}
                  </span>
                  <span className="text-base whitespace-nowrap">
                    <span className="font-semibold text-ink-700">{balance.remaining}</span>
                    <span className="text-ink-300">{` / ${balance.total} days`}</span>
                  </span>
                </div>
                <ProgressBar
                  value={balance.used}
                  max={balance.total}
                  accent={balance.accent}
                  label={`${balance.label}: ${balance.remaining} of ${balance.total} days remaining`}
                />
              </li>
            ))}
          </ul>
        )}

        {footer ? <div className="mt-8">{footer}</div> : null}
      </div>
    </Card>
  );
}
