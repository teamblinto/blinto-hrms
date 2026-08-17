import { useMemo, useState } from 'react';

import downloadIcon from '@/assets/icons/download.svg';
import eyeIcon from '@/assets/icons/eye.svg';
import filterIcon from '@/assets/icons/filter.svg';
import infoIcon from '@/assets/icons/info.svg';
import leaveAnnual from '@/assets/icons/leave-annual.svg';
import leaveCompassionate from '@/assets/icons/leave-compassionate.svg';
import leaveSick from '@/assets/icons/leave-sick.svg';
import pencilIcon from '@/assets/icons/pencil.svg';
import { ProfileBanner } from '@/components/layout/profile-banner';
import { Button, IconButton } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { TableFooter } from '@/components/ui/pagination';
import { DataTable, TableHeadRow, TableRow, Td, Th } from '@/components/ui/table';
import { LEAVE_BALANCES, LEAVE_REQUESTS, LEAVE_TOTALS } from '@/data/fixtures';
import type { LeaveKind, LeaveRequest } from '@/data/types';
import { useCurrentUser } from '@/features/auth/session-context';
import { LeaveBalancesCard } from '@/features/dashboard/leave-balances-card';
import { formatDayInMonth, formatLongDate } from '@/lib/format';

import { LeaveStatusBadge } from './leave-status-badge';
import { type LeaveDraft, RequestLeaveForm } from './request-leave-form';

const KIND_ICON: Record<LeaveKind, string> = {
  annual: leaveAnnual,
  casual: leaveAnnual,
  compensatory: leaveCompassionate,
  maternity: leaveCompassionate,
  personal: leaveCompassionate,
  sick: leaveSick,
};

const ROW_ACTION_ICON = { approved: eyeIcon, pending: pencilIcon, rejected: infoIcon } as const;
const ROW_ACTION_LABEL = { approved: 'View', pending: 'Edit', rejected: 'Details' } as const;

const PAGE_SIZE = 3;

function describeDuration(request: LeaveRequest): string {
  const range =
    request.startDate === request.endDate
      ? formatDayInMonth(request.startDate)
      : `${formatDayInMonth(request.startDate)} - ${formatDayInMonth(request.endDate)}`;

  return `${request.durationDays} ${request.durationDays === 1 ? 'Day' : 'Days'} (${range})`;
}

export function LeavesPage(): React.JSX.Element {
  const user = useCurrentUser();
  const [requests, setRequests] = useState<LeaveRequest[]>(LEAVE_REQUESTS);
  const [page, setPage] = useState(1);

  const total = requests.length;
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));

  const visible = useMemo(
    () => requests.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
    [page, requests],
  );

  function addRequest(draft: LeaveDraft): void {
    const kind = (draft.leaveType || 'annual') as LeaveKind;
    const start = draft.startDate || new Date().toISOString().slice(0, 10);
    const end = draft.endDate || start;
    const days = Math.max(1, Math.round((Date.parse(end) - Date.parse(start)) / 86_400_000) + 1);

    setRequests((previous) => [
      {
        appliedOn: new Date().toISOString().slice(0, 10),
        durationDays: days,
        endDate: end,
        id: `lr-${Date.now()}`,
        kind,
        label: `${kind.charAt(0).toUpperCase()}${kind.slice(1)} Leave`,
        reason: draft.reason,
        startDate: start,
        status: 'pending',
      },
      ...previous,
    ]);
    setPage(1);
  }

  return (
    <>
      <ProfileBanner
        user={user}
        action={
          <Button variant="onBrand" size="lg" className="min-w-[290px]">
            New leave application
          </Button>
        }
      />

      <div className="grid gap-8 xl:grid-cols-[minmax(0,400px)_minmax(0,1fr)]">
        <LeaveBalancesCard
          balances={LEAVE_BALANCES}
          onViewAll={() => setPage(1)}
          footer={
            <div className="grid grid-cols-2 gap-4 border-t border-line-300 pt-6">
              <SummaryTile
                value={LEAVE_TOTALS.daysRemaining}
                label="Days remaining"
                className="bg-brand-50 text-ink-900"
              />
              <SummaryTile
                value={LEAVE_TOTALS.daysTaken}
                label="Days taken"
                className="bg-surface-subtle text-brand-500"
              />
            </div>
          }
        />

        <RequestLeaveForm onSubmit={addRequest} />
      </div>

      <section className="flex flex-col gap-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <h2 className="font-display text-2xl font-bold text-ink-800">Request History</h2>
          <div className="flex items-center gap-2">
            <IconButton label="Filter requests" className="rounded border border-line-400">
              <Icon src={filterIcon} size={14} />
            </IconButton>
            <IconButton label="Export requests" className="rounded border border-line-400">
              <Icon src={downloadIcon} size={14} />
            </IconButton>
          </div>
        </div>

        <DataTable
          label="Leave request history"
          minWidth={860}
          head={
            <TableHeadRow>
              <Th variant="caps">Leave Type</Th>
              <Th variant="caps">Duration</Th>
              <Th variant="caps">Applied On</Th>
              <Th variant="caps">Action</Th>
              <Th variant="caps">Status</Th>
            </TableHeadRow>
          }
        >
          {visible.map((request) => (
            <TableRow key={request.id}>
              <Td>
                <span className="flex items-center gap-3">
                  <span className="flex size-8 items-center justify-center rounded-lg bg-brand-50">
                    <Icon src={KIND_ICON[request.kind]} size={16} />
                  </span>
                  <strong className="font-bold text-ink-800">{request.label}</strong>
                </span>
              </Td>
              <Td>{describeDuration(request)}</Td>
              <Td className="text-ink-400">{formatLongDate(request.appliedOn)}</Td>
              <Td>
                <IconButton label={`${ROW_ACTION_LABEL[request.status]} ${request.label} request`}>
                  <Icon src={ROW_ACTION_ICON[request.status]} size={18} />
                </IconButton>
              </Td>
              <Td>
                <LeaveStatusBadge status={request.status} />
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
          variant="compact"
          className="px-0"
        />
      </section>
    </>
  );
}

function SummaryTile({
  className,
  label,
  value,
}: {
  className?: string;
  label: string;
  value: number;
}): React.JSX.Element {
  return (
    <div className={`rounded-lg px-4 py-5 text-center ${className ?? ''}`}>
      <p className="font-display text-4xl font-bold">{value}</p>
      <p className="mt-1 text-[10px] leading-[15px] font-bold tracking-wide text-ink-600 uppercase">
        {label}
      </p>
    </div>
  );
}
