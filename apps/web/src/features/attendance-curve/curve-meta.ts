import {
  type CountedCurveStatus,
  type CurveDay,
  countedDays,
  type CurveBucket,
  type CurveCounts,
  type CurvePeriod,
  type CurveStep,
} from '@repo/types';

/** The four counted statuses, in the order every chart, legend and table lists them. */
export const CURVE_SERIES: readonly {
  status: CountedCurveStatus;
  key: keyof CurveCounts;
  label: string;
  /** For the charts, which draw in SVG rather than with classes. */
  color: string;
  /** The same colour as a Tailwind class, for legends and bars drawn in HTML. */
  swatch: string;
}[] = [
  {
    status: 'ON_TIME',
    key: 'onTime',
    label: 'On time',
    color: '#14a77d',
    swatch: 'bg-success-500',
  },
  { status: 'LATE', key: 'late', label: 'Late', color: '#f58f29', swatch: 'bg-warning-600' },
  { status: 'ABSENT', key: 'absent', label: 'Absent', color: '#ba1a1a', swatch: 'bg-danger-500' },
  { status: 'LEAVE', key: 'leave', label: 'Leave', color: '#0066ff', swatch: 'bg-brand-500' },
];

/** The colour of a weekend or holiday column on the wave. */
export const OFF_DAY_COLOR = '#ebebeb';

export const PERIOD_OPTIONS: readonly { value: CurvePeriod; label: string }[] = [
  { value: 'THIS_MONTH', label: 'This month' },
  { value: 'LAST_3_MONTHS', label: 'Last 3 months' },
  { value: 'LAST_6_MONTHS', label: 'Last 6 months' },
  { value: 'THIS_YEAR', label: 'This year' },
];

export type CurveChartKind = 'WAVE' | 'BAR' | 'PIE';
export type CurveUnit = 'COUNT' | 'PERCENT';

const MONTH = new Intl.DateTimeFormat('en-US', { month: 'short', timeZone: 'UTC' });
const DAY = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const WEEKDAY = new Intl.DateTimeFormat('en-US', {
  weekday: 'short',
  month: 'short',
  day: 'numeric',
  timeZone: 'UTC',
});
const CLOCK = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit' });

function utc(date: string): Date {
  return new Date(`${date}T00:00:00Z`);
}

/** "Oct" for a month's bar, "Oct 5" for a week's. */
export function bucketLabel(bucket: Pick<CurveBucket, 'key' | 'from'>, step: CurveStep): string {
  return step === 'MONTH' ? MONTH.format(utc(bucket.from)) : DAY.format(utc(bucket.from));
}

/** "Tue, Oct 6". */
export function dayLabel(date: string): string {
  return WEEKDAY.format(utc(date));
}

/** "9:42 AM", in the reader's own clock. */
export function clockLabel(at: string): string {
  return CLOCK.format(new Date(at));
}

/** One decimal at most, and none when it would be ".0". */
function tidy(value: number): number {
  return Math.round(value * 10) / 10;
}

/** A status's share of the counted days, as a percentage; zero when nothing was counted. */
export function percentOf(counts: CurveCounts, key: keyof CurveCounts): number {
  const total = countedDays(counts);

  return total === 0 ? 0 : tidy((counts[key] / total) * 100);
}

/** A status as the chosen unit shows it: "12" or "40%". */
export function valueLabel(counts: CurveCounts, key: keyof CurveCounts, unit: CurveUnit): string {
  return unit === 'PERCENT' ? `${String(percentOf(counts, key))}%` : String(counts[key]);
}

/** The counts as the chosen unit charts them. */
export function inUnit(counts: CurveCounts, unit: CurveUnit): CurveCounts {
  if (unit === 'COUNT') {
    return counts;
  }

  return {
    onTime: percentOf(counts, 'onTime'),
    late: percentOf(counts, 'late'),
    absent: percentOf(counts, 'absent'),
    leave: percentOf(counts, 'leave'),
  };
}

/** What a day says when it is picked, in one line. */
export function describeDay(day: CurveDay): string {
  const date = dayLabel(day.date);

  switch (day.status) {
    case 'ON_TIME':
      return `${date} · On time${day.clockInAt ? ` · in at ${clockLabel(day.clockInAt)}` : ''}`;
    case 'LATE':
      return `${date} · Late${day.clockInAt ? ` · in at ${clockLabel(day.clockInAt)}` : ''}`;
    case 'ABSENT':
      return `${date} · Absent`;
    case 'LEAVE':
      return `${date} · On leave${day.note ? ` · ${day.note}` : ''}`;
    case 'OFF':
      return `${date} · ${day.note ?? 'Not a working day'}`;
    case 'PENDING':
      return `${date} · Leave waiting for a decision, not counted yet`;
    case 'NOT_COUNTED':
      return `${date} · Not counted`;
  }
}
