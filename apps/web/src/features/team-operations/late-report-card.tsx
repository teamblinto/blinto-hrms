import { useState } from 'react';

import { Avatar } from '@/components/ui/avatar';
import { Card } from '@/components/ui/card';
import { SectionHeading } from '@/components/ui/page-header';
import { useLateReport } from '@/data/queries';
import { formatDuration } from '@/lib/format';
import { cn } from '@/lib/cn';

/** The current month as `YYYY-MM`, which is what the report opens on. */
function currentMonth(): string {
  return new Date().toISOString().slice(0, 7);
}

/** `2026-08-05` → `5 Aug`, for listing the dates behind a total. */
function shortDay(iso: string): string {
  return new Date(`${iso}T12:00:00Z`).toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  });
}

/**
 * How loudly to state a monthly total. Same thresholds as the dashboard card, so a number
 * does not change meaning between the two places it appears.
 */
function tallyTone(days: number): string {
  if (days >= 5) return 'bg-danger-50 text-danger-700 ring-danger-500/20';
  if (days >= 3) return 'bg-warning-50 text-warning-600 ring-warning-500/25';

  return 'bg-surface-subtle text-ink-600 ring-line-300';
}

/**
 * Lateness for a chosen month.
 *
 * Any month can be asked for, including months long closed: attendance records are never
 * deleted, so this reads history rather than a running total and a report on last March
 * answers the same as it would have in March.
 *
 * The dates behind each total are listed rather than only the count. "4 late days" invites
 * the question "which?", and a manager about to raise it with somebody needs the answer in
 * front of them.
 */
export function LateReportCard(): React.JSX.Element {
  const [month, setMonth] = useState(currentMonth);
  const report = useLateReport(month);

  const items = report.data?.items ?? [];

  return (
    <Card>
      <div className="flex flex-col gap-5 p-5 sm:p-6">
        <SectionHeading
          title="Late Arrivals Report"
          description={
            report.data
              ? `${String(report.data.totalLateDays)} late day${
                  report.data.totalLateDays === 1 ? '' : 's'
                } across ${String(items.length)} employee${items.length === 1 ? '' : 's'} in ${
                  report.data.monthLabel
                }`
              : 'Late days for any month on record.'
          }
          action={
            <label className="flex items-center gap-2 text-sm text-ink-600">
              <span className="sr-only sm:not-sr-only">Month</span>
              <input
                type="month"
                value={month}
                // No `max`: a closed month is the normal thing to look at, and a future
                // month simply returns nothing rather than an error.
                onChange={(event) => {
                  setMonth(event.target.value || currentMonth());
                }}
                className="rounded-lg border border-line-400 bg-white px-3 py-1.5 text-sm text-ink-800 transition-all duration-200 hover:border-brand-200 focus:border-brand-500 focus:shadow-[0_0_0_3px_rgb(0_102_255/0.12)] focus:outline-none"
              />
            </label>
          }
        />

        {report.isPending ? (
          <p role="status" className="py-8 text-center text-sm text-ink-400">
            Loading…
          </p>
        ) : items.length === 0 ? (
          <div className="flex flex-col items-center gap-1.5 py-10 text-center">
            <p className="text-sm font-semibold text-ink-700">No late arrivals</p>
            <p className="text-xs text-ink-400">
              {report.data
                ? `Nobody clocked in late in ${report.data.monthLabel}.`
                : 'Nothing recorded for this month.'}
            </p>
          </div>
        ) : (
          <ul className="flex flex-col divide-y divide-line-200">
            {items.map((row) => (
              <li
                key={row.employee.id}
                className="flex flex-wrap items-center gap-3 py-3 transition-colors duration-150"
              >
                <Avatar
                  name={row.employee.fullName}
                  src={row.employee.avatarUrl ?? undefined}
                  size={36}
                />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-ink-800">
                    {row.employee.fullName}
                  </p>
                  <p className="truncate text-xs text-ink-400">
                    {row.dates.map(shortDay).join(', ')}
                  </p>
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  {/*
                    Cumulative minutes as well as the day count: five arrivals two minutes
                    late is a different conversation from five an hour late, and the count
                    alone cannot tell them apart.
                  */}
                  {row.totalMinutesLate > 0 ? (
                    <span className="text-xs text-ink-400 tabular-nums">
                      {`${formatDuration(row.totalMinutesLate)} total`}
                    </span>
                  ) : null}
                  <span
                    className={cn(
                      'rounded-full px-2.5 py-1 text-xs font-bold tabular-nums ring-1',
                      tallyTone(row.lateDays),
                    )}
                  >
                    {`${String(row.lateDays)} day${row.lateDays === 1 ? '' : 's'}`}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Card>
  );
}
