import type { CurvePeriod } from '@repo/types';
import { useId, useState } from 'react';

import { Card } from '@/components/ui/card';
import { Select } from '@/components/ui/input';
import { useAttendanceCurve } from '@/data/queries';
import { cn } from '@/lib/cn';

import { type CurveChartKind, type CurveUnit, PERIOD_OPTIONS } from './curve-meta';
import { Segmented } from './segmented';
import { BarTotals, CurveLegend, CurveTable, PieTotals } from './totals-chart';
import { WaveChart } from './wave-chart';

export interface AttendanceCurveCardProps {
  /** Somebody else's curve, for HR; your own when omitted. */
  userId?: string;
  /** Inside a dialog that already names the person, the card drops its own frame. */
  bare?: boolean;
  className?: string;
}

/**
 * The attendance curve: a period's working days as bars, a ring, or -- for this month -- the
 * day-by-day wave.
 *
 * Bars first, because they answer the question most people bring ("how did the last few
 * months go") at a glance; the wave is the closer look at one month. Weekends, holidays,
 * days before somebody joined, leave still waiting for a decision and today before the shift
 * ends are not counted anywhere on it, so the totals are the totals the reports use.
 */
export function AttendanceCurveCard({
  bare = false,
  className,
  userId,
}: AttendanceCurveCardProps): React.JSX.Element {
  const periodId = useId();
  const headingId = useId();
  const [period, setPeriod] = useState<CurvePeriod>('THIS_MONTH');
  const [chosen, setChosen] = useState<CurveChartKind>('BAR');
  const [unit, setUnit] = useState<CurveUnit>('COUNT');
  const [asTable, setAsTable] = useState(false);
  const curve = useAttendanceCurve(period, userId);

  // The wave draws one month's days; past that it would be too dense to read on a phone.
  const waveAllowed = period === 'THIS_MONTH';
  const kind: CurveChartKind = chosen === 'WAVE' && !waveAllowed ? 'BAR' : chosen;
  const data = curve.data;

  const content = (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <h2 id={headingId} className="text-base font-semibold text-ink-900">
          Attendance curve
        </h2>
        <div className="w-full sm:w-44">
          <label htmlFor={periodId} className="sr-only">
            Period
          </label>
          <Select
            id={periodId}
            value={period}
            onChange={(event) => setPeriod(event.target.value as CurvePeriod)}
            options={PERIOD_OPTIONS.map((option) => ({ ...option }))}
          />
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Segmented
          label="Chart"
          value={kind}
          onChange={setChosen}
          className="flex-1 sm:flex-none"
          options={[
            { value: 'BAR', label: 'Bar' },
            { value: 'PIE', label: 'Pie' },
            {
              value: 'WAVE',
              label: 'Wave',
              disabled: !waveAllowed,
              hint: waveAllowed ? undefined : 'The wave shows this month only.',
            },
          ]}
        />
        <Segmented
          label="Show as"
          value={unit}
          onChange={setUnit}
          className={cn('flex-1 sm:flex-none', kind === 'WAVE' && 'invisible')}
          options={[
            { value: 'COUNT', label: 'Days' },
            { value: 'PERCENT', label: '%' },
          ]}
        />
      </div>

      {curve.isError ? (
        <p role="alert" className="py-10 text-center text-sm text-danger-700">
          The curve could not be loaded.
        </p>
      ) : !data ? (
        <p role="status" className="py-16 text-center text-sm text-ink-400">
          Loading…
        </p>
      ) : (
        <div className={cn('flex flex-col gap-3', curve.isFetching && 'opacity-70')}>
          {asTable ? (
            <CurveTable
              buckets={data.buckets}
              step={data.step}
              unit={unit}
              caption="Attendance by period"
            />
          ) : kind === 'WAVE' ? (
            <WaveChart days={data.days} />
          ) : kind === 'PIE' ? (
            <PieTotals counts={data.totals} unit={unit} />
          ) : (
            <BarTotals buckets={data.buckets} step={data.step} unit={unit} />
          )}

          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <CurveLegend counts={data.totals} unit={kind === 'WAVE' ? 'COUNT' : unit} />
            <button
              type="button"
              className="self-start text-xs font-semibold text-brand-650 underline sm:self-auto"
              onClick={() => setAsTable((current) => !current)}
            >
              {asTable ? 'Show as chart' : 'Show as table'}
            </button>
          </div>
        </div>
      )}
    </div>
  );

  return bare ? (
    <section aria-labelledby={headingId} className={className}>
      {content}
    </section>
  ) : (
    <Card className={cn('p-4 sm:p-6', className)}>
      <section aria-labelledby={headingId}>{content}</section>
    </Card>
  );
}
