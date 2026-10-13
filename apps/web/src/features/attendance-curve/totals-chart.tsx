import type { CurveBucket, CurveCounts, CurveStep } from '@repo/types';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';

import { bucketLabel, CURVE_SERIES, type CurveUnit, inUnit, valueLabel } from './curve-meta';

export interface BarTotalsProps {
  buckets: readonly CurveBucket[];
  step: CurveStep;
  unit: CurveUnit;
}

/**
 * One stacked bar per week or month: on time at the base, then late, absent, and leave.
 *
 * In percentages each bar is that bar's own days, so a short month and a long one stand the
 * same height and are compared by their mix rather than by how many days they had.
 */
export function BarTotals({ buckets, step, unit }: BarTotalsProps): React.JSX.Element {
  const data = buckets.map((bucket) => ({
    label: bucketLabel(bucket, step),
    ...inUnit(bucket.counts, unit),
  }));

  return (
    <div className="h-56 w-full" aria-hidden="true">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 4, bottom: 0, left: -18 }}>
          <CartesianGrid vertical={false} stroke="#ebebeb" />
          <XAxis dataKey="label" tickLine={false} axisLine={false} fontSize={11} />
          <YAxis
            allowDecimals={false}
            tickLine={false}
            axisLine={false}
            fontSize={11}
            domain={unit === 'PERCENT' ? [0, 100] : [0, 'auto']}
            unit={unit === 'PERCENT' ? '%' : undefined}
          />
          <Tooltip
            cursor={{ fill: 'rgba(0, 102, 255, 0.06)' }}
            formatter={(value, name) => [unit === 'PERCENT' ? `${String(value)}%` : value, name]}
          />
          {CURVE_SERIES.map((series, index) => (
            <Bar
              key={series.key}
              dataKey={series.key}
              name={series.label}
              stackId="days"
              fill={series.color}
              maxBarSize={48}
              radius={index === CURVE_SERIES.length - 1 ? [4, 4, 0, 0] : undefined}
              isAnimationActive={false}
            />
          ))}
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export interface PieTotalsProps {
  counts: CurveCounts;
  unit: CurveUnit;
}

/** The whole period's days in one ring, labelled in the legend beside it. */
export function PieTotals({ counts, unit }: PieTotalsProps): React.JSX.Element {
  const data = CURVE_SERIES.map((series) => ({
    name: series.label,
    value: counts[series.key],
    label: valueLabel(counts, series.key, unit),
    color: series.color,
  })).filter((slice) => slice.value > 0);

  if (data.length === 0) {
    return <p className="py-16 text-center text-sm text-ink-400">No counted days yet.</p>;
  }

  return (
    <div className="h-56 w-full" aria-hidden="true">
      <ResponsiveContainer width="100%" height="100%">
        <PieChart>
          <Pie
            data={data}
            dataKey="value"
            nameKey="name"
            innerRadius="55%"
            outerRadius="85%"
            paddingAngle={data.length > 1 ? 2 : 0}
            isAnimationActive={false}
          >
            {data.map((slice) => (
              <Cell key={slice.name} fill={slice.color} stroke="none" />
            ))}
          </Pie>
          <Tooltip
            formatter={(_value, name, item) => [(item.payload as { label: string }).label, name]}
          />
        </PieChart>
      </ResponsiveContainer>
    </div>
  );
}

export interface CurveLegendProps {
  counts: CurveCounts;
  unit: CurveUnit;
}

/** The four statuses with their totals: the legend and the summary in one row. */
export function CurveLegend({ counts, unit }: CurveLegendProps): React.JSX.Element {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-2" aria-label="Totals for the period">
      {CURVE_SERIES.map((series) => (
        <li key={series.key} className="flex items-center gap-1.5 text-sm text-ink-600">
          <span aria-hidden="true" className={`size-2.5 rounded-full ${series.swatch}`} />
          {series.label}
          <span className="font-semibold text-ink-900 tabular-nums">
            {valueLabel(counts, series.key, unit)}
          </span>
        </li>
      ))}
    </ul>
  );
}

export interface CurveTableProps {
  buckets: readonly CurveBucket[];
  step: CurveStep;
  unit: CurveUnit;
  caption: string;
}

/**
 * The chart's numbers as a table: what a screen reader is given in place of the drawing, and
 * what anybody who would rather read than look can switch to.
 */
export function CurveTable({ buckets, caption, step, unit }: CurveTableProps): React.JSX.Element {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[320px] text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="border-b border-line-200 text-left text-xs text-ink-400">
            <th scope="col" className="py-2 pr-3 font-medium">
              {step === 'MONTH' ? 'Month' : 'Week of'}
            </th>
            {CURVE_SERIES.map((series) => (
              <th key={series.key} scope="col" className="px-2 py-2 text-right font-medium">
                {series.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {buckets.map((bucket) => (
            <tr key={bucket.key} className="border-b border-line-200 last:border-0">
              <th scope="row" className="py-2 pr-3 text-left font-medium text-ink-700">
                {bucketLabel(bucket, step)}
              </th>
              {CURVE_SERIES.map((series) => (
                <td key={series.key} className="px-2 py-2 text-right text-ink-800 tabular-nums">
                  {valueLabel(bucket.counts, series.key, unit)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
