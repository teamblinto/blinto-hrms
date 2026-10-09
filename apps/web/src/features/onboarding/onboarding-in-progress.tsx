import { generatePath, Link } from 'react-router-dom';

import { ROUTES } from '@/app/navigation';
import { Avatar } from '@/components/ui/avatar';
import { Card } from '@/components/ui/card';
import { ProgressBar } from '@/components/ui/progress-bar';
import { useOnboardingsInProgress } from '@/data/queries';
import { formatMediumDate } from '@/lib/format';

/**
 * Everybody still being onboarded, for HR to work from.
 *
 * Absent when nobody is: an empty panel saying so would be a standing reminder of nothing.
 * Each row opens the person's record, where the checklist is ticked.
 */
export function OnboardingInProgress(): React.JSX.Element | null {
  const onboardings = useOnboardingsInProgress();
  const rows = onboardings.data ?? [];

  if (rows.length === 0) {
    return null;
  }

  return (
    <Card className="flex flex-col gap-4 p-5 sm:p-6">
      <div>
        <h2 className="font-display text-xl leading-tight font-semibold tracking-tight text-ink-900">
          Onboarding in progress
        </h2>
        <p className="mt-1 text-sm text-ink-500">
          New joiners with something still to finish. Open one to tick what has arrived.
        </p>
      </div>

      <ul className="flex flex-col divide-y divide-line-200">
        {rows.map((row) => (
          <li key={row.userId} className="py-3 first:pt-0 last:pb-0">
            <Link
              to={generatePath(ROUTES.workforceMember, { userId: row.userId })}
              className="flex items-center gap-3 rounded-lg hover:bg-surface-subtle"
            >
              <Avatar name={row.fullName} src={row.avatarUrl ?? undefined} size={36} />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold text-ink-800">{row.fullName}</p>
                <p className="text-xs text-ink-400">Started {formatMediumDate(row.startedAt)}</p>
              </div>
              <div className="flex w-32 shrink-0 flex-col gap-1">
                <span className="text-right text-xs font-semibold text-ink-600">
                  {row.doneCount} of {row.totalCount}
                </span>
                <ProgressBar
                  value={row.doneCount}
                  max={row.totalCount}
                  accent="var(--color-success-500)"
                  label={`${row.fullName}'s onboarding progress`}
                />
              </div>
            </Link>
          </li>
        ))}
      </ul>
    </Card>
  );
}
