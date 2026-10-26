import { useState } from 'react';

import type { LeaveUsageSummary } from '@repo/types';

import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Modal } from '@/components/ui/modal';
import { SectionHeading } from '@/components/ui/page-header';
import { DataTable, TableHeadRow, TableRow, Td, Th } from '@/components/ui/table';
import { STATUS_BY_API } from '@/data/adapters';
import { useMyLeaveUsage } from '@/data/queries';
import { formatLongDate } from '@/lib/format';

import { describeDays, halfDayLabel } from './leave-duration';
import { LeaveStatusBadge } from './leave-status-badge';

/**
 * The employee's leave year, already added up.
 *
 * Every figure comes from the server: full and half days taken, what was consumed from each
 * balance -- by the balance that actually paid, so a half day of casual leave paid from
 * annual leave counts as annual leave -- and what pending requests would consume if HR
 * approves them, kept apart. Rejected and cancelled requests appear in the detail table but
 * never in a total.
 */
export function LeaveUsageCard(): React.JSX.Element | null {
  const usage = useMyLeaveUsage();
  const [open, setOpen] = useState(false);

  if (!usage.data) {
    return null;
  }

  const data = usage.data;

  return (
    <Card className="flex flex-col gap-5 p-5 sm:p-6">
      <SectionHeading
        title="Leave Usage"
        description={`Approved, uncancelled leave in ${String(data.leaveYear)}. Pending requests are shown separately until HR decides.`}
        action={
          <Button variant="secondary" size="sm" onClick={() => setOpen(true)}>
            View leave dates
          </Button>
        }
      />

      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <UsageTile label="Full days taken" value={String(data.fullDayCount)} />
        <UsageTile label="Half days taken" value={String(data.halfDayCount)} />
        <UsageTile label="Days consumed" value={describeDays(data.consumedDays)} strong />
        <UsageTile label="Pending (not yet deducted)" value={describeDays(data.pendingDays)} />
      </dl>

      <ul className="flex flex-col divide-y divide-line-300 rounded-xl border border-line-300">
        {data.byType.map((type) => (
          <li
            key={type.leaveTypeId}
            className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-sm"
          >
            <span className="flex items-center gap-2 font-medium text-ink-800">
              <span
                aria-hidden="true"
                className="size-2.5 rounded-full"
                style={{ backgroundColor: type.color }}
              />
              {type.leaveTypeName}
            </span>
            <span className="text-ink-600 tabular-nums">
              {`${describeDays(type.consumedDays)} consumed`}
              {type.pendingDays > 0 ? ` · ${describeDays(type.pendingDays)} pending` : ''}
            </span>
          </li>
        ))}
      </ul>

      {open ? <UsageDetailModal data={data} onClose={() => setOpen(false)} /> : null}
    </Card>
  );
}

function UsageTile({
  label,
  strong = false,
  value,
}: {
  label: string;
  strong?: boolean;
  value: string;
}): React.JSX.Element {
  return (
    <div
      className={
        strong
          ? 'rounded-lg bg-brand-50 px-3 py-3 text-center'
          : 'rounded-lg bg-surface-subtle px-3 py-3 text-center'
      }
    >
      <dd className="font-display text-2xl font-bold text-ink-900 tabular-nums">{value}</dd>
      <dt className="mt-1 text-[10px] leading-[15px] font-bold tracking-wide text-ink-600 uppercase">
        {label}
      </dt>
    </div>
  );
}

/** One row per leave date: what was taken, from which balance, and where it stands. */
function UsageDetailModal({
  data,
  onClose,
}: {
  data: LeaveUsageSummary;
  onClose: () => void;
}): React.JSX.Element {
  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title="Your leave dates"
      description="Every date you asked for this leave year. Only approved rows count towards what you have used."
      footer={<Button onClick={onClose}>Close</Button>}
    >
      {data.records.length === 0 ? (
        <p className="py-6 text-center text-sm text-ink-400">No leave requested this year yet.</p>
      ) : (
        <DataTable
          label="Leave dates"
          minWidth={640}
          head={
            <TableHeadRow>
              <Th variant="caps">Date</Th>
              <Th variant="caps">Leave Type</Th>
              <Th variant="caps">Duration</Th>
              <Th variant="caps">Deducted From</Th>
              <Th variant="caps">Amount</Th>
              <Th variant="caps">Status</Th>
            </TableHeadRow>
          }
        >
          {data.records.map((record) => {
            const status = STATUS_BY_API[record.status] ?? 'pending';
            const counted = record.status === 'APPROVED';

            return (
              <TableRow key={`${record.requestId}-${record.date}`}>
                <Td label="Date" className="whitespace-nowrap">
                  {formatLongDate(record.date)}
                </Td>
                <Td label="Leave type">{record.leaveTypeName}</Td>
                <Td label="Duration">
                  {record.durationType === 'HALF_DAY'
                    ? `Half day · ${halfDayLabel(record.halfDayPeriod)}`
                    : 'Full day'}
                </Td>
                <Td label="Deducted from">
                  {record.status === 'PENDING'
                    ? `${record.chargedLeaveTypeName} (expected)`
                    : counted
                      ? record.chargedLeaveTypeName
                      : '—'}
                </Td>
                <Td label="Amount" className="tabular-nums">
                  {counted || record.status === 'PENDING' ? describeDays(record.amount) : '—'}
                </Td>
                <Td label="Status">
                  <LeaveStatusBadge status={status} />
                </Td>
              </TableRow>
            );
          })}
        </DataTable>
      )}
    </Modal>
  );
}
