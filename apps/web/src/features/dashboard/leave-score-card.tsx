import { Link } from 'react-router-dom';

import type { LeaveScore } from '@repo/types';

import { ROUTES } from '@/app/navigation';
import { Card } from '@/components/ui/card';
import { LeavePolicyLink } from '@/features/leaves/leave-policy-dialog';
import { cn } from '@/lib/cn';
import { formatMonth } from '@/lib/format';

export interface LeaveScoreCardProps {
  score: LeaveScore;
  /** Whether to offer the organisation-wide list. HR and administrators only. */
  seesEveryone: boolean;
  className?: string;
}

/** The same bands as the attendance card, so the two read on one scale. */
function toneFor(score: number): { value: string; ring: string } {
  if (score >= 90) {
    return { ring: 'ring-success-500/20', value: 'text-success-500' };
  }

  if (score >= 70) {
    return { ring: 'ring-warning-500/25', value: 'text-warning-600' };
  }

  return { ring: 'ring-danger-500/20', value: 'text-danger-500' };
}

/**
 * This month's leave score, for the person reading it.
 *
 * The first line is the approved leave, and it costs nothing, and the card says so in as
 * many words. That line exists to answer the question the card otherwise raises -- "does
 * taking my leave lower my score?" -- with a visible no. What the score measures is how the
 * leave was asked for and handed over, which are the parts an employee controls.
 */
export function LeaveScoreCard({
  className,
  score,
  seesEveryone,
}: LeaveScoreCardProps): React.JSX.Element {
  const tone = toneFor(score.score);

  const lines = [
    {
      count: score.approvedDays,
      detail: 'taking leave costs nothing',
      key: 'approved',
      label: score.approvedDays === 1 ? 'Day of approved leave' : 'Days of approved leave',
      penalty: 0,
    },
    {
      count: score.outOfPolicyRequestCount,
      detail: 'filed with less notice than the policy asks',
      key: 'late',
      label: score.outOfPolicyRequestCount === 1 ? 'Late request' : 'Late requests',
      penalty: score.outOfPolicyRequestCount * 10,
    },
    {
      count: score.missingHandoverCount,
      detail: 'not confirmed by your manager',
      key: 'handover',
      label: score.missingHandoverCount === 1 ? 'Missing handover' : 'Missing handovers',
      penalty: score.missingHandoverCount * 10,
    },
    {
      count: score.unapprovedLeaveCount,
      detail: 'refused, and taken anyway',
      key: 'unapproved',
      label: score.unapprovedLeaveCount === 1 ? 'Unapproved leave' : 'Unapproved leaves',
      penalty: score.unapprovedLeaveCount * 20,
    },
  ];

  return (
    <Card className={cn('flex flex-col gap-4 p-5 sm:p-6', className)}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-display text-xl leading-tight font-semibold tracking-tight text-ink-900">
            Leave Score
          </h2>
          <p className="mt-1 text-sm text-ink-500">
            {formatMonth(score.month)} · resets each month
          </p>
        </div>

        {/* The figure, and beneath it the rules it was counted by: top right, as asked. */}
        <div className="flex shrink-0 flex-col items-end gap-2">
          <span className={cn('rounded-2xl bg-white px-4 py-2 ring-1 tabular-nums', tone.ring)}>
            <span className={cn('font-display text-3xl leading-none font-semibold', tone.value)}>
              {score.score}
            </span>
            <span className="ml-1 text-sm text-ink-400">/ 100</span>
          </span>
          <LeavePolicyLink />
        </div>
      </div>

      <ul className="flex flex-col gap-1.5">
        {lines.map((line) => (
          <li
            key={line.key}
            className="flex items-center justify-between gap-3 rounded-xl px-3 py-2 odd:bg-ink-50"
          >
            <span className="min-w-0">
              <span className="block text-sm font-semibold text-ink-800">
                {line.count} {line.label}
              </span>
              <span className="block truncate text-xs text-ink-400">{line.detail}</span>
            </span>
            <span
              className={cn(
                'shrink-0 text-sm font-semibold tabular-nums',
                line.penalty > 0 ? 'text-danger-500' : 'text-ink-400',
              )}
            >
              {line.penalty > 0 ? `−${String(line.penalty)}` : '—'}
            </span>
          </li>
        ))}
      </ul>

      {seesEveryone ? (
        <Link
          to={ROUTES.leaveScores}
          className="self-start rounded-lg border border-line-200 bg-white px-2.5 py-1.5 text-sm font-medium text-ink-500 shadow-card transition-all duration-200 ease-out hover:border-brand-200 hover:text-brand-600"
        >
          See everyone’s scores
        </Link>
      ) : null}
    </Card>
  );
}
