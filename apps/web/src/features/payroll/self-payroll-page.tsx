import calendarBlue from '@/assets/icons/calendar-blue.svg';
import downloadBlue from '@/assets/icons/download-blue.svg';
import { IconButton } from '@/components/ui/button';
import { Card, CardHeader } from '@/components/ui/card';
import { Icon } from '@/components/ui/icon';
import { StatCard } from '@/components/ui/stat-card';
import { DataTable, TableHeadRow, TableRow, Td, Th } from '@/components/ui/table';
import { PAY_CYCLE, PAYSTUBS, SELF_PAYROLL_SUMMARY } from '@/data/fixtures';
import {
  formatCurrency,
  formatCurrencyPrefixed,
  formatDayInMonth,
  formatLongDate,
  formatMediumDate,
} from '@/lib/format';

function Footnote({ children }: { children: React.ReactNode }): React.JSX.Element {
  return (
    <span className="flex items-center gap-2 text-sm text-brand-500">
      <Icon src={calendarBlue} size={14} />
      {children}
    </span>
  );
}

export function SelfPayrollPage(): React.JSX.Element {
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2 sm:gap-6 lg:grid-cols-3 lg:gap-8">
        <StatCard
          label="Next pay date"
          value={formatMediumDate(SELF_PAYROLL_SUMMARY.nextPayDate)}
          footnote={<Footnote>{`In ${SELF_PAYROLL_SUMMARY.daysUntilPayDate} days`}</Footnote>}
        />
        <StatCard
          label="Projected net pay"
          value={formatCurrency(SELF_PAYROLL_SUMMARY.projectedNetPay)}
          footnote={
            <Footnote>
              <span>
                {'Including '}
                <span className="text-success-500">{`${SELF_PAYROLL_SUMMARY.overtimeHours}h`}</span>
                {' of Overtime'}
              </span>
            </Footnote>
          }
        />
        <StatCard
          label="Estimated appraisal day"
          value={SELF_PAYROLL_SUMMARY.appraisalDate}
          footnote={<Footnote>{SELF_PAYROLL_SUMMARY.appraisalNote}</Footnote>}
        />
      </div>

      <div className="grid gap-5 sm:gap-6 xl:gap-8 xl:grid-cols-[minmax(0,1fr)_minmax(0,455px)]">
        <Card className="overflow-hidden">
          <div className="px-6 py-5">
            <CardHeader
              title="Recent Paystubs"
              action={
                <button
                  type="button"
                  className="text-sm font-medium text-brand-500 hover:underline"
                >
                  View All
                </button>
              }
            />
          </div>

          <DataTable
            label="Recent paystubs"
            minWidth={560}
            head={
              <TableHeadRow className="bg-surface-subtle">
                <Th>Pay Date</Th>
                <Th>Pay Period</Th>
                <Th>Gross pay</Th>
                <Th>Net Pay</Th>
                <Th className="text-center">Action</Th>
              </TableHeadRow>
            }
          >
            {PAYSTUBS.map((stub) => (
              <TableRow key={stub.id}>
                <Td label="Pay date" className="text-lg text-ink-800">
                  {formatLongDate(stub.payDate)}
                </Td>
                <Td label="Period" className="text-sm text-ink-400">
                  {`${formatDayInMonth(stub.periodStart)} - ${formatDayInMonth(stub.periodEnd)}`}
                </Td>
                <Td label="Gross" className="text-lg text-ink-800">
                  {formatCurrency(stub.grossPay)}
                </Td>
                <Td label="Net" className="text-lg text-ink-800">
                  {formatCurrency(stub.netPay)}
                </Td>
                <Td className="text-center">
                  <IconButton label={`Download paystub for ${formatLongDate(stub.payDate)}`}>
                    <Icon src={downloadBlue} size={18} />
                  </IconButton>
                </Td>
              </TableRow>
            ))}
          </DataTable>
        </Card>

        <Card>
          <div className="border-b border-line-300 px-6 py-5">
            <CardHeader
              title="Current Cycle Breakdown"
              description={`${formatDayInMonth(PAY_CYCLE.periodStart)} - ${formatLongDate(PAY_CYCLE.periodEnd)}`}
            />
          </div>

          <div className="flex flex-col gap-4 px-6 py-6">
            <h3 className="text-lg text-ink-400">Earnings</h3>
            <dl className="flex flex-col gap-3">
              {PAY_CYCLE.earnings.map((line) => (
                <div key={line.label} className="flex items-baseline justify-between gap-4">
                  <dt className="text-base text-ink-700">{line.label}</dt>
                  <dd className="text-base text-ink-700">{formatCurrencyPrefixed(line.amount)}</dd>
                </div>
              ))}
            </dl>

            <div className="flex items-baseline justify-between gap-4 border-t border-dashed border-line-400 pt-4">
              <p className="text-lg font-semibold text-ink-800">Gross Earnings</p>
              <p className="font-display text-lg font-bold text-ink-900">
                {formatCurrencyPrefixed(PAY_CYCLE.grossEarnings)}
              </p>
            </div>

            <h3 className="mt-2 text-lg text-ink-400">Deductions</h3>
            <dl className="flex flex-col gap-3">
              {PAY_CYCLE.deductions.map((line) => (
                <div key={line.label} className="flex items-baseline justify-between gap-4">
                  <dt className="text-base text-ink-700">{line.label}</dt>
                  <dd className="text-base text-warning-600">
                    {`- ${formatCurrencyPrefixed(line.amount)}`}
                  </dd>
                </div>
              ))}
            </dl>

            <div className="mt-2 flex flex-wrap items-center justify-between gap-4 rounded-lg bg-slate-900 px-5 py-4 text-white">
              <p className="text-sm font-semibold">Estimated Net Pay</p>
              <p className="font-display text-xl font-bold">
                {formatCurrencyPrefixed(PAY_CYCLE.netPay)}
              </p>
            </div>
          </div>
        </Card>
      </div>
    </>
  );
}
