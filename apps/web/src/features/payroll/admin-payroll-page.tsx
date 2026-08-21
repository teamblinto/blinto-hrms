import { useMemo, useState } from 'react';

import filterIcon from '@/assets/icons/filter.svg';
import { Avatar } from '@/components/ui/avatar';
import { Badge, type BadgeTone } from '@/components/ui/badge';
import { IconButton } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Icon } from '@/components/ui/icon';
import { SearchInput, Select } from '@/components/ui/input';
import { TableFooter } from '@/components/ui/pagination';
import { StatCard } from '@/components/ui/stat-card';
import { DataTable, TableHeadRow, TableRow, Td, Th } from '@/components/ui/table';
import { DEPARTMENT_OPTIONS, PAYROLL_METRICS, PAYROLL_RUNS } from '@/data/fixtures';
import type { PayrollStatus } from '@/data/types';
import { formatCurrency, formatDayInMonth, formatMediumDate } from '@/lib/format';

import { PayrollAdjustmentDialog } from './payroll-adjustment-dialog';

const STATUS_TONE: Record<PayrollStatus, BadgeTone> = {
  approved: 'success',
  'on-hold': 'danger',
  pending: 'warning',
};

const STATUS_LABEL: Record<PayrollStatus, string> = {
  approved: 'Approved',
  'on-hold': 'On Hold',
  pending: 'Pending',
};

const PAGE_SIZE = 7;

export function AdminPayrollPage(): React.JSX.Element {
  const [query, setQuery] = useState('');
  const [department, setDepartment] = useState('all');
  const [page, setPage] = useState(1);
  const [adjustmentOpen, setAdjustmentOpen] = useState(false);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();

    return needle
      ? PAYROLL_RUNS.filter((run) => run.employee.name.toLowerCase().includes(needle))
      : PAYROLL_RUNS;
  }, [query]);

  const total = filtered.length;
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2 sm:gap-6 lg:grid-cols-3 lg:gap-8">
        <StatCard label="Next pay day" value={formatMediumDate(PAYROLL_METRICS.nextPayDate)} />
        <StatCard
          label="Total monthly payroll"
          value={formatCurrency(PAYROLL_METRICS.totalMonthlyPayroll)}
        />
        <StatCard label="Total head count" value={PAYROLL_METRICS.headCount} />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-4">
          <SearchInput
            label="Search payroll by employee"
            containerClassName="w-full sm:w-[228px]"
            className="py-2.5"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setPage(1);
            }}
          />
          <Select
            aria-label="Filter by department"
            options={DEPARTMENT_OPTIONS}
            value={department}
            onChange={(event) => setDepartment(event.target.value)}
            className="rounded-2xl py-2.5 text-sm"
          />
        </div>

        <IconButton
          label="Payroll adjustments"
          onClick={() => setAdjustmentOpen(true)}
          className="rounded-lg bg-brand-500 p-3 hover:bg-brand-600"
        >
          <Icon src={filterIcon} size={18} className="brightness-0 invert" />
        </IconButton>
      </div>

      <Card className="overflow-hidden">
        <DataTable
          label="Payroll runs"
          minWidth={980}
          head={
            <TableHeadRow>
              <Th className="pl-6">Employee</Th>
              <Th>Pay Period</Th>
              <Th>Base Salary</Th>
              <Th>Overtime</Th>
              <Th>Deductions</Th>
              <Th>Net Pay</Th>
              <Th className="pr-6 text-center">Status</Th>
            </TableHeadRow>
          }
        >
          {filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE).map((run) => (
            <TableRow key={run.id}>
              <Td label="Employee" className="pl-6">
                <span className="flex items-center gap-3">
                  <Avatar name={run.employee.name} src={run.employee.avatarUrl} size={32} />
                  <span className="min-w-0">
                    <span className="block text-sm font-bold text-ink-800">
                      {run.employee.name}
                    </span>
                    <span className="block text-xs text-ink-400">{run.employee.title}</span>
                  </span>
                </span>
              </Td>
              <Td label="Department" className="text-sm text-ink-400">
                {`${formatDayInMonth(run.periodStart)} - ${formatDayInMonth(run.periodEnd)}`}
              </Td>
              <Td label="Base salary">{formatCurrency(run.baseSalary)}</Td>
              <Td label="Overtime">{formatCurrency(run.overtime, { fractionDigits: 2 })}</Td>
              <Td label="Deductions">{formatCurrency(run.deductions)}</Td>
              <Td label="Net pay">{formatCurrency(run.netPay)}</Td>
              <Td className="pr-6 text-center">
                <Badge tone={STATUS_TONE[run.status]}>{STATUS_LABEL[run.status]}</Badge>
              </Td>
            </TableRow>
          ))}
        </DataTable>

        <TableFooter
          page={page}
          pageCount={pageCount}
          pageSize={PAGE_SIZE}
          total={total}
          onPageChange={setPage}
          className="border-t border-line-300"
        />
      </Card>

      <PayrollAdjustmentDialog
        open={adjustmentOpen}
        onClose={() => setAdjustmentOpen(false)}
        onApply={() => undefined}
      />
    </>
  );
}
