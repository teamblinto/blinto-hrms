import {
  type AttendanceReportFilters,
  countedDays,
  type CurvePeriod,
  type DepartmentAttendance,
  type EmployeeAttendanceRow,
  onTimeRate,
} from '@repo/types';
import { useId, useMemo, useState } from 'react';

import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { FilterSelect } from '@/components/ui/filter-select';
import { Select } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';
import { PageHeader, SectionHeading } from '@/components/ui/page-header';
import { useToast } from '@/components/ui/toast-context';
import { exportsApi } from '@/data/api';
import { useAttendanceReport, useDepartments, useDirectory } from '@/data/queries';
import { AttendanceCurveCard } from '@/features/attendance-curve/attendance-curve-card';
import {
  CURVE_SERIES,
  type CurveUnit,
  PERIOD_OPTIONS,
  percentOf,
} from '@/features/attendance-curve/curve-meta';
import { Segmented } from '@/features/attendance-curve/segmented';
import {
  BarTotals,
  CurveLegend,
  CurveTable,
  PieTotals,
} from '@/features/attendance-curve/totals-chart';
import { ApiError } from '@/lib/api-client';
import { cn } from '@/lib/cn';

type SortKey = 'name' | 'onTime' | 'late' | 'absent' | 'leave' | 'rate';
type Shortcut = 'ALL' | 'PUNCTUAL' | 'LATE';

/**
 * Attendance across the company, for HR and administrators.
 *
 * Three views, each answering one question management brings: how the company is doing
 * (the overview), where the problem is (departments, compared in percentages because they
 * differ in size), and who needs a conversation or a word of thanks (the employee table,
 * with the person's own curve a click away). Every figure is person-days, counted by the same
 * rules as each employee's own curve, so the two can never disagree.
 */
export function AttendanceReportsPage(): React.JSX.Element {
  const toast = useToast();
  const periodId = useId();
  const [period, setPeriod] = useState<CurvePeriod>('THIS_MONTH');
  const [departmentId, setDepartmentId] = useState('');
  const [userId, setUserId] = useState('');
  const [opened, setOpened] = useState<EmployeeAttendanceRow | null>(null);
  const [exporting, setExporting] = useState(false);

  const filters: AttendanceReportFilters = {
    period,
    ...(departmentId ? { departmentId } : {}),
    ...(userId ? { userId } : {}),
  };
  const report = useAttendanceReport(filters);
  const departments = useDepartments();
  const directory = useDirectory();
  const data = report.data;

  async function download(): Promise<void> {
    setExporting(true);

    try {
      await exportsApi.attendanceReport(filters);
    } catch (cause) {
      toast.error('Export failed', {
        description: cause instanceof ApiError ? cause.message : 'Could not download the report.',
      });
    } finally {
      setExporting(false);
    }
  }

  return (
    <>
      <PageHeader
        title="Attendance Reports"
        description="On time, late, absent and on leave across the company, by department and by person."
        actions={
          <Button
            variant="secondary"
            className="w-full sm:w-auto"
            disabled={exporting || !data}
            onClick={() => void download()}
          >
            {exporting ? 'Preparing…' : 'Export CSV'}
          </Button>
        }
      />

      <div className="grid gap-3 sm:grid-cols-3">
        <div>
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
        <FilterSelect
          label="Department"
          allLabel="All departments"
          value={departmentId}
          onChange={setDepartmentId}
          options={(departments.data ?? []).map((item) => ({ label: item.name, value: item.id }))}
        />
        <FilterSelect
          label="Employee"
          allLabel="All employees"
          value={userId}
          onChange={setUserId}
          options={(directory.data ?? []).map((person) => ({
            label: person.fullName,
            value: person.id,
          }))}
        />
      </div>

      {report.isError ? (
        <Card className="p-6">
          <p role="alert" className="text-sm text-danger-700">
            The report could not be loaded.
          </p>
        </Card>
      ) : !data ? (
        <Card className="p-6">
          <p role="status" className="text-sm text-ink-400">
            Loading…
          </p>
        </Card>
      ) : (
        <div className={cn('flex flex-col gap-4 sm:gap-6', report.isFetching && 'opacity-70')}>
          <Overview report={data} />
          <DepartmentComparison departments={data.departments} />
          <EmployeeTable rows={data.employees} onOpen={setOpened} />
        </div>
      )}

      {opened ? (
        <Modal
          open
          onClose={() => setOpened(null)}
          size="lg"
          title={opened.employee.fullName}
          description={[opened.employee.designation, opened.employee.department]
            .filter(Boolean)
            .join(' · ')}
        >
          <AttendanceCurveCard userId={opened.employee.id} bare />
        </Modal>
      ) : null}
    </>
  );
}

/* --------------------------------------------------------------------------------------- */

function Overview({
  report,
}: {
  report: NonNullable<ReturnType<typeof useAttendanceReport>['data']>;
}): React.JSX.Element {
  const [kind, setKind] = useState<'BAR' | 'PIE'>('BAR');
  const [unit, setUnit] = useState<CurveUnit>('COUNT');
  const [asTable, setAsTable] = useState(false);
  const rate = onTimeRate(report.totals);

  const tiles = [
    {
      label: 'On-time rate',
      value: rate === null ? '—' : `${String(rate)}%`,
      tone: 'text-success-500',
    },
    { label: 'Late days', value: String(report.totals.late), tone: 'text-warning-600' },
    { label: 'Absent days', value: String(report.totals.absent), tone: 'text-danger-500' },
    { label: 'Leave days', value: String(report.totals.leave), tone: 'text-brand-500' },
    { label: 'Employees', value: String(report.employeeCount), tone: 'text-ink-900' },
  ];

  return (
    <section aria-labelledby="overview-heading" className="flex flex-col gap-4">
      <h2 id="overview-heading" className="sr-only">
        Company overview
      </h2>
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {tiles.map((tile) => (
          <Card key={tile.label} className="flex flex-col gap-1 p-4">
            <dt className="text-xs font-semibold tracking-wide text-ink-400 uppercase">
              {tile.label}
            </dt>
            <dd className={cn('text-2xl font-bold tabular-nums', tile.tone)}>{tile.value}</dd>
          </Card>
        ))}
      </dl>

      <Card className="flex flex-col gap-4 p-4 sm:p-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <SectionHeading
            title="Company overview"
            description="Every employee's days added together, in person-days."
          />
          <div className="flex flex-wrap gap-2">
            <Segmented
              label="Chart"
              value={kind}
              onChange={setKind}
              className="flex-1 sm:flex-none"
              options={[
                { value: 'BAR', label: 'Bar' },
                { value: 'PIE', label: 'Pie' },
              ]}
            />
            <Segmented
              label="Show as"
              value={unit}
              onChange={setUnit}
              className="flex-1 sm:flex-none"
              options={[
                { value: 'COUNT', label: 'Days' },
                { value: 'PERCENT', label: '%' },
              ]}
            />
          </div>
        </div>

        {asTable ? (
          <CurveTable
            buckets={report.buckets}
            step={report.step}
            unit={unit}
            caption="Company attendance by period"
          />
        ) : kind === 'PIE' ? (
          <PieTotals counts={report.totals} unit={unit} />
        ) : (
          <BarTotals buckets={report.buckets} step={report.step} unit={unit} />
        )}

        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <CurveLegend counts={report.totals} unit={unit} />
          <button
            type="button"
            className="self-start text-xs font-semibold text-brand-650 underline sm:self-auto"
            onClick={() => setAsTable((current) => !current)}
          >
            {asTable ? 'Show as chart' : 'Show as table'}
          </button>
        </div>
      </Card>
    </section>
  );
}

/* --------------------------------------------------------------------------------------- */

type DepartmentSort = 'NAME' | 'LATE' | 'ABSENT';

/**
 * Departments side by side, each as one bar of its own days in percentages.
 *
 * Percentages, always: a department of three and one of thirty cannot be compared by
 * counts, and "which department has the problem" is a question about proportion.
 */
function DepartmentComparison({
  departments,
}: {
  departments: readonly DepartmentAttendance[];
}): React.JSX.Element {
  const [sort, setSort] = useState<DepartmentSort>('NAME');

  const sorted = useMemo(
    () =>
      [...departments].sort((left, right) => {
        if (sort === 'LATE') {
          return percentOf(right.counts, 'late') - percentOf(left.counts, 'late');
        }

        if (sort === 'ABSENT') {
          return percentOf(right.counts, 'absent') - percentOf(left.counts, 'absent');
        }

        return left.name.localeCompare(right.name);
      }),
    [departments, sort],
  );

  return (
    <Card className="flex flex-col gap-4 p-4 sm:p-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <SectionHeading
          title="Departments"
          description="Each department's days as a share of its own total."
        />
        <Segmented
          label="Sort departments"
          value={sort}
          onChange={setSort}
          options={[
            { value: 'NAME', label: 'Name' },
            { value: 'LATE', label: 'Most late' },
            { value: 'ABSENT', label: 'Most absent' },
          ]}
        />
      </div>

      {sorted.length === 0 ? (
        <p className="py-6 text-center text-sm text-ink-400">Nobody matches these filters.</p>
      ) : (
        <ul className="flex flex-col gap-4">
          {sorted.map((department) => {
            const total = countedDays(department.counts);

            return (
              <li key={department.departmentId ?? 'none'} className="flex flex-col gap-1.5">
                <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
                  <span className="font-semibold text-ink-800">{department.name}</span>
                  <span className="text-xs text-ink-400">
                    {department.employeeCount}{' '}
                    {department.employeeCount === 1 ? 'employee' : 'employees'} · {total} days
                    counted
                  </span>
                </div>
                <div
                  role="img"
                  aria-label={`${department.name}: ${CURVE_SERIES.map(
                    (series) =>
                      `${series.label} ${String(percentOf(department.counts, series.key))}%`,
                  ).join(', ')}`}
                  className="flex h-3 w-full overflow-hidden rounded-full bg-line-200"
                >
                  {CURVE_SERIES.map((series) => (
                    <span
                      key={series.key}
                      className={series.swatch}
                      style={{ width: `${String(percentOf(department.counts, series.key))}%` }}
                    />
                  ))}
                </div>
                <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-ink-500 tabular-nums">
                  {CURVE_SERIES.map((series) => (
                    <span key={series.key}>
                      {series.label} {percentOf(department.counts, series.key)}%
                    </span>
                  ))}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

/* --------------------------------------------------------------------------------------- */

const COLUMNS: { key: SortKey; label: string; numeric: boolean }[] = [
  { key: 'name', label: 'Employee', numeric: false },
  { key: 'onTime', label: 'On time', numeric: true },
  { key: 'late', label: 'Late', numeric: true },
  { key: 'absent', label: 'Absent', numeric: true },
  { key: 'leave', label: 'Leave', numeric: true },
  { key: 'rate', label: 'On-time %', numeric: true },
];

function sortValue(row: EmployeeAttendanceRow, key: SortKey): number | string {
  switch (key) {
    case 'name':
      return row.employee.fullName;
    case 'rate':
      // Nobody to count sorts below everybody, whichever way the column runs.
      return row.onTimeRate ?? -1;
    default:
      return row.counts[key];
  }
}

/**
 * Everybody in the filters, one row each, sortable by any column -- with two shortcuts for
 * the questions asked most: who has been most punctual, and who has been late most often.
 */
function EmployeeTable({
  onOpen,
  rows,
}: {
  rows: readonly EmployeeAttendanceRow[];
  onOpen: (row: EmployeeAttendanceRow) => void;
}): React.JSX.Element {
  const [sortKey, setSortKey] = useState<SortKey>('name');
  const [ascending, setAscending] = useState(true);
  const [shortcut, setShortcut] = useState<Shortcut>('ALL');

  const visible = useMemo(() => {
    if (shortcut === 'PUNCTUAL') {
      return [...rows]
        .filter((row) => row.onTimeRate !== null)
        .sort(
          (left, right) =>
            (right.onTimeRate ?? 0) - (left.onTimeRate ?? 0) ||
            right.counts.onTime - left.counts.onTime,
        )
        .slice(0, 5);
    }

    if (shortcut === 'LATE') {
      return [...rows]
        .filter((row) => row.counts.late > 0)
        .sort((left, right) => right.counts.late - left.counts.late)
        .slice(0, 5);
    }

    return [...rows].sort((left, right) => {
      const a = sortValue(left, sortKey);
      const b = sortValue(right, sortKey);
      const order =
        typeof a === 'string' && typeof b === 'string' ? a.localeCompare(b) : Number(a) - Number(b);

      return ascending ? order : -order;
    });
  }, [rows, sortKey, ascending, shortcut]);

  function sortBy(key: SortKey): void {
    setShortcut('ALL');

    if (key === sortKey) {
      setAscending((current) => !current);
    } else {
      setSortKey(key);
      // Names read A to Z; figures read largest first.
      setAscending(key === 'name');
    }
  }

  return (
    <Card className="flex flex-col gap-4 p-4 sm:p-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <SectionHeading
          title="Employees"
          description="Days per person. On-time % is on-time days out of the days each person was expected at work; leave is not counted against it."
        />
        <Segmented
          label="Show"
          value={shortcut}
          onChange={setShortcut}
          options={[
            { value: 'ALL', label: 'All' },
            { value: 'PUNCTUAL', label: 'Top 5 punctual' },
            { value: 'LATE', label: 'Top 5 late' },
          ]}
        />
      </div>

      {visible.length === 0 ? (
        <p className="py-6 text-center text-sm text-ink-400">
          {shortcut === 'LATE'
            ? 'Nobody was late in this period.'
            : 'Nobody matches these filters.'}
        </p>
      ) : (
        <div className="-mx-4 overflow-x-auto sm:mx-0">
          <table className="w-full min-w-[640px] text-sm">
            <caption className="sr-only">Attendance by employee</caption>
            <thead>
              <tr className="border-b border-line-300 text-xs text-ink-400">
                {COLUMNS.map((column) => (
                  <th
                    key={column.key}
                    scope="col"
                    aria-sort={
                      shortcut === 'ALL' && sortKey === column.key
                        ? ascending
                          ? 'ascending'
                          : 'descending'
                        : undefined
                    }
                    className={cn(
                      'px-4 py-3 font-medium',
                      column.numeric ? 'text-right' : 'text-left',
                    )}
                  >
                    <button
                      type="button"
                      className="inline-flex items-center gap-1 hover:text-ink-800"
                      onClick={() => sortBy(column.key)}
                    >
                      {column.label}
                      {shortcut === 'ALL' && sortKey === column.key ? (
                        <span aria-hidden="true">{ascending ? '▲' : '▼'}</span>
                      ) : null}
                    </button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {visible.map((row) => (
                <tr key={row.employee.id} className="border-b border-line-200 last:border-0">
                  <th scope="row" className="px-4 py-3 text-left font-normal">
                    <button
                      type="button"
                      className="flex items-center gap-3 text-left hover:text-brand-600"
                      onClick={() => onOpen(row)}
                    >
                      <Avatar
                        name={row.employee.fullName}
                        src={row.employee.avatarUrl ?? undefined}
                        size={32}
                      />
                      <span className="min-w-0">
                        <span className="block font-semibold text-ink-800">
                          {row.employee.fullName}
                        </span>
                        <span className="block text-xs text-ink-400">
                          {row.employee.department ?? 'No department'}
                        </span>
                      </span>
                    </button>
                  </th>
                  <td className="px-4 py-3 text-right tabular-nums">{row.counts.onTime}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{row.counts.late}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{row.counts.absent}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{row.counts.leave}</td>
                  <td className="px-4 py-3 text-right font-semibold tabular-nums">
                    {row.onTimeRate === null ? '—' : `${String(row.onTimeRate)}%`}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}
