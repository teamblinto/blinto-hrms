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

        <ul className="mt-6 flex flex-col gap-4">
          {balances.map((balance) => (
            <li key={balance.kind} className="flex flex-col gap-1">
              <div className="flex items-end justify-between gap-4">
                <span className="text-base text-ink-700">{balance.label}</span>
                <span className="text-base whitespace-nowrap">
                  <span className="font-semibold text-ink-700">{balance.used}</span>
                  <span className="text-ink-300">{` / ${balance.total} days`}</span>
                </span>
              </div>
              <ProgressBar
                value={balance.used}
                max={balance.total}
                accent={balance.accent}
                label={`${balance.label}: ${balance.used} of ${balance.total} days used`}
              />
            </li>
          ))}
        </ul>

        {footer ? <div className="mt-8">{footer}</div> : null}
      </div>
    </Card>
  );
}
