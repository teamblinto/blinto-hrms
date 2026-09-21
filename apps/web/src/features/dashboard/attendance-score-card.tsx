import { Link } from 'react-router-dom';

import type { AttendanceScore } from '@repo/types';

import { ROUTES } from '@/app/navigation';
import { Card } from '@/components/ui/card';
import { cn } from '@/lib/cn';
import { formatMonth, formatShortDate } from '@/lib/format';

export interface AttendanceScoreCardProps {
  score: AttendanceScore;
  /** Whether to offer the organisation-wide list. HR and administrators only. */
  seesEveryone: boolean;
  className?: string;
}

/**
 * How the figure reads at a glance.
 *
 * Banded rather than a single colour, because 100 and 40 are not the same news and a card
 * that looks identical either way makes somebody do the arithmetic to find out which they
 * have. The bands are deliberately generous at the top: the score only moves when the policy
 * was actually departed from, so anything at 90 is one late arrival past the allowance.
 */
function toneFor(score: number): { label: string; value: string; ring: string } {
  if (score >= 90) {
    return { label: 'text-success-500', ring: 'ring-success-500/20', value: 'text-success-500' };
  }

  if (score >= 70) {
    return { label: 'text-warning-600', ring: 'ring-warning-500/25', value: 'text-warning-600' };
  }

  return { label: 'text-danger-500', ring: 'ring-danger-500/20', value: 'text-danger-500' };
}

/**
 * This month's attendance score, for the person reading it.
 *
 * Shown to every employee, deliberately: a figure somebody is measured by that they cannot
 * see is a figure they cannot act on, and the whole value of a monthly score is that it can
 * still be changed while the month is running.
 *
 * The deductions are itemised rather than summarised. "72" on its own invites a dispute about
 * the number; "two late arrivals past the allowance, one unexplained absence" is a statement
 * about days, which is what an employee can actually check and answer.
 */
export function AttendanceScoreCard({
  className,
  score,
  seesEveryone,
}: AttendanceScoreCardProps): React.JSX.Element {
  const tone = toneFor(score.score);

  const lines = [
    {
      count: score.lateCount,
      detail:
        score.excessLateCount > 0
          ? `${String(score.excessLateCount)} past the ${String(score.freeLateAllowance)} allowed`
          : `within the ${String(score.freeLateAllowance)} allowed`,
      key: 'late',
      label: score.lateCount === 1 ? 'Late arrival' : 'Late arrivals',
      penalty: score.excessLateCount * 10,
    },
    {
      count: score.unauthorizedAbsenceCount,
      detail: 'days missed with no leave requested, or marked by your manager',
      key: 'absence',
      label: score.unauthorizedAbsenceCount === 1 ? 'Unexplained absence' : 'Unexplained absences',
      penalty: score.unauthorizedAbsenceCount * 20,
    },
  ];

  return (
    <Card className={cn('flex flex-col gap-4 p-5 sm:p-6', className)}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-display text-xl leading-tight font-semibold tracking-tight text-ink-900">
            Attendance Score
          </h2>
          <p className="mt-1 text-sm text-ink-500">
            {formatMonth(score.month)} · resets each month
          </p>
          {/*
            Said only when it is not the first of the month: a month that reads 100 despite
            a fortnight of gaps needs the reader to know the gaps were before the score
            existed, or before the person did.
          */}
          {score.countedFrom.slice(0, 7) > score.month ? (
            <p className="mt-0.5 text-xs text-ink-400">Before the score began · not counted</p>
          ) : !score.countedFrom.endsWith('-01') ? (
            <p className="mt-0.5 text-xs text-ink-400">
              {`Counted from ${formatShortDate(score.countedFrom)}`}
            </p>
          ) : null}
        </div>

        <span
          className={cn('shrink-0 rounded-2xl bg-white px-4 py-2 ring-1 tabular-nums', tone.ring)}
        >
          <span className={cn('font-display text-3xl leading-none font-semibold', tone.value)}>
            {score.score}
          </span>
          <span className="ml-1 text-sm text-ink-400">/ 100</span>
        </span>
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
          to={ROUTES.attendanceScores}
          className="self-start rounded-lg border border-line-200 bg-white px-2.5 py-1.5 text-sm font-medium text-ink-500 shadow-card transition-all duration-200 ease-out hover:border-brand-200 hover:text-brand-600"
        >
          See everyone’s scores
        </Link>
      ) : null}
    </Card>
  );
}
