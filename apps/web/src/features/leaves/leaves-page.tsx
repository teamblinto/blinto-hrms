import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';

import downloadIcon from '@/assets/icons/download.svg';
import eyeIcon from '@/assets/icons/eye.svg';
import infoIcon from '@/assets/icons/info.svg';
import leaveAnnual from '@/assets/icons/leave-annual.svg';
import leaveCompassionate from '@/assets/icons/leave-compassionate.svg';
import leaveSick from '@/assets/icons/leave-sick.svg';
import pencilIcon from '@/assets/icons/pencil.svg';
import { ProfileBanner } from '@/components/layout/profile-banner';
import { Button, IconButton } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { TableFooter } from '@/components/ui/pagination';
import { SectionHeading } from '@/components/ui/page-header';
import { DataTable, TableHeadRow, TableRow, Td, Th } from '@/components/ui/table';
import { exportsApi } from '@/data/api';
import { toLeaveBalance, toLeaveRequest } from '@/data/adapters';
import {
  useCreateLeaveRequest,
  useLeaveRequestById,
  useMyLeaveBalances,
  useMyLeaveRequests,
} from '@/data/queries';
import type { LeaveKind, LeaveRequest } from '@/data/types';
import { ApiError } from '@/lib/api-client';
import { useToast } from '@/components/ui/toast-context';
import { useExport } from '@/lib/use-export';
import { useCurrentUser } from '@/features/auth/session-context';
import { useClearLeaveNotifications } from '@/features/notifications/use-clear-section';
import { LeaveBalancesCard } from '@/features/dashboard/leave-balances-card';
import { formatDayInMonth, formatLongDate } from '@/lib/format';

import { describeDeduction, describeDays, halfDayLabel } from './leave-duration';
import { LeaveRequestDialog } from './leave-request-dialog';
import { LeaveStatusBadge } from './leave-status-badge';
import { LeaveUsageCard } from './leave-usage-card';
import { type LeaveDraft, RequestLeaveForm } from './request-leave-form';

const KIND_ICON: Record<LeaveKind, string> = {
  annual: leaveAnnual,
  casual: leaveAnnual,
  compensatory: leaveCompassionate,
  maternity: leaveCompassionate,
  personal: leaveCompassionate,
  sick: leaveSick,
};

const ROW_ACTION_ICON = {
  approved: eyeIcon,
  pending: pencilIcon,
  // Still approved, and waiting on a decision about the cancellation: there is something to
  // look at, not something to edit.
  'cancellation-requested': eyeIcon,
  rejected: infoIcon,
  withdrawn: infoIcon,
} as const;
const ROW_ACTION_LABEL = {
  approved: 'View',
  pending: 'Edit',
  'cancellation-requested': 'View',
  rejected: 'Details',
  withdrawn: 'Details',
} as const;

const PAGE_SIZE = 3;

function describeDuration(request: LeaveRequest): string {
  const range =
    request.startDate === request.endDate
      ? formatDayInMonth(request.startDate)
      : `${formatDayInMonth(request.startDate)} - ${formatDayInMonth(request.endDate)}`;

  if (request.durationType === 'HALF_DAY') {
    return `Half day · ${halfDayLabel(request.halfDayPeriod)} (${range})`;
  }

  return `${describeDays(request.durationDays)} (${range})`;
}

export function LeavesPage(): React.JSX.Element {
  const user = useCurrentUser();
  const [page, setPage] = useState(1);
  const [formError, setFormError] = useState<string | null>(null);
  const [openRequest, setOpenRequest] = useState<LeaveRequest | null>(null);
  const csv = useExport();
  /*
   * A request named in the address opens at once -- a notification saying "your leave was
   * approved" lands here, and the thing it was about should be on screen rather than
   * somewhere in the list below.
   */
  const [params, setParams] = useSearchParams();
  const linked = useLeaveRequestById(params.get('request'));
  /*
   * The row the reader chose wins; otherwise the one the address names. Derived rather than
   * copied into state, so closing the linked one is a matter of dropping it from the
   * address -- which also stops the fetch -- with no second copy to keep in step.
   */
  const shown = openRequest ?? (linked.data ? toLeaveRequest(linked.data) : null);

  const balances = useMyLeaveBalances();
  // Explicitly the signed-in employee. The list endpoint widens to the whole organisation
  // when it is given no filter and the caller can read others, which is what put everybody's
  // leave on this screen for HR and administrators.
  const requests = useMyLeaveRequests(user.id, page, PAGE_SIZE);
  const createRequest = useCreateLeaveRequest();
  const toast = useToast();

  const cards = (balances.data ?? []).map(toLeaveBalance);
  const visible: LeaveRequest[] = (requests.data?.items ?? []).map(toLeaveRequest);
  /*
   * Reading your own leave retires the notifications about your own leave, and nothing else.
   * An HR user's own page used to clear the whole organisation's on the way past.
   */
  useClearLeaveNotifications(visible.map((request) => request.id));
  const total = requests.data?.total ?? 0;
  const pageCount = requests.data?.totalPages ?? 1;

  // The tiles under the balance card total every leave type, which is what the design
  // shows: one figure for what is left across the year and one for what has been taken.
  const daysRemaining = cards.reduce((sum, balance) => sum + balance.remaining, 0);
  const daysTaken = cards.reduce((sum, balance) => sum + balance.used, 0);

  async function submitRequest(draft: LeaveDraft): Promise<void> {
    setFormError(null);

    try {
      const filed = await createRequest.mutateAsync({
        leaveTypeId: draft.leaveType,
        startDate: draft.startDate,
        endDate: draft.endDate,
        reason: draft.reason,
        urgency: draft.urgency === 'emergency' ? 'EMERGENCY' : 'REGULAR',
        durationType: draft.durationType,
        halfDayPeriod: draft.durationType === 'HALF_DAY' ? draft.halfDayPeriod : null,
      });
      setPage(1);
      /*
       * The new request lands on page one of a list further down the screen, which on a phone
       * is entirely out of view. Without this the form simply emptied itself, which reads as
       * having lost the entry rather than filed it.
       *
       * Every request now waits for HR, so the toast never says approved. A late request says
       * what it costs on the score; anything else says where the days are expected to come
       * from. A team conflict was already shown on the form, and is repeated in the bell.
       */
      if (filed.policyVerdict === 'OUT_OF_POLICY') {
        toast.info('Submitted — waiting for HR approval', {
          durationMs: 8000,
          description: `${filed.outOfPolicyReason ?? 'Filed with less notice than the policy asks.'} It counts as a late request on your leave score.`,
        });
      } else {
        toast.success('Submitted — waiting for HR approval', {
          description: `Nothing is deducted until HR approves it. It is expected to come out of ${filed.chargedLeaveType.name}.`,
        });
      }
    } catch (error) {
      // The API refuses overlapping ranges and cross-year spans by design, so its
      // message is the useful one to show rather than a generic failure.
      const message = error instanceof ApiError ? error.message : 'Could not submit the request.';
      setFormError(message);
      toast.error('Request not submitted', { description: message });
      throw error instanceof Error ? error : new Error('Submission failed');
    }
  }

  return (
    <>
      <ProfileBanner
        user={user}
        action={
          <Button variant="onBrand" size="lg" className="w-full sm:w-auto sm:min-w-[290px]">
            New leave application
          </Button>
        }
      />

      <div className="grid gap-5 sm:gap-6 xl:gap-8 xl:grid-cols-[minmax(0,400px)_minmax(0,1fr)]">
        <LeaveBalancesCard
          balances={cards}
          onViewAll={() => setPage(1)}
          footer={
            <div className="grid grid-cols-2 gap-4 border-t border-line-300 pt-6">
              <SummaryTile
                value={daysRemaining}
                label="Days remaining"
                className="bg-brand-50 text-ink-900"
              />
              <SummaryTile
                value={daysTaken}
                label="Days taken"
                className="bg-surface-subtle text-brand-500"
              />
            </div>
          }
        />

        <RequestLeaveForm
          onSubmit={submitRequest}
          error={formError}
          submitting={createRequest.isPending}
        />
      </div>

      <LeaveUsageCard />

      <section className="flex flex-col gap-6">
        <SectionHeading
          title="Request History"
          description="Every request you have made, newest first."
          action={
            <IconButton
              label={csv.isPending ? 'Preparing export' : 'Export requests as CSV'}
              className="rounded-lg border border-line-400"
              disabled={csv.isPending}
              onClick={() => {
                // Scoped to this employee, matching the table it sits beside.
                csv.run(() => exportsApi.leaveRequests({ userId: user.id }));
              }}
            >
              <Icon src={downloadIcon} size={14} />
            </IconButton>
          }
        />

        {csv.error ? (
          <p role="alert" className="text-base text-danger-500">
            {csv.error}
          </p>
        ) : null}

        <DataTable
          label="Leave request history"
          minWidth={980}
          head={
            <TableHeadRow>
              <Th variant="caps">Leave Type</Th>
              <Th variant="caps">Duration</Th>
              <Th variant="caps">Deducted From</Th>
              <Th variant="caps">Applied On</Th>
              <Th variant="caps">Status</Th>
              <Th variant="caps">Action</Th>
            </TableHeadRow>
          }
        >
          {visible.map((request) => (
            <TableRow key={request.id}>
              <Td label="Leave type">
                <span className="flex items-center gap-3">
                  <span className="flex size-8 items-center justify-center rounded-lg bg-brand-50">
                    <Icon src={KIND_ICON[request.kind]} size={16} />
                  </span>
                  <strong className="font-bold text-ink-800">{request.label}</strong>
                </span>
              </Td>
              <Td label="Duration">{describeDuration(request)}</Td>
              <Td label="Deducted from" className="text-ink-500">
                {request.status === 'approved' || request.status === 'pending'
                  ? describeDeduction(request)
                  : '—'}
              </Td>
              <Td label="Applied on" className="text-ink-400">
                {formatLongDate(request.appliedOn)}
              </Td>
              <Td label="Status">
                <LeaveStatusBadge status={request.status} />
              </Td>
              <Td>
                <IconButton
                  label={`${ROW_ACTION_LABEL[request.status]} ${request.label} request`}
                  onClick={() => setOpenRequest(request)}
                >
                  <Icon src={ROW_ACTION_ICON[request.status]} size={18} />
                </IconButton>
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

      {/* Keyed and mounted only while open, so each row opens with its own values. */}
      {shown ? (
        <LeaveRequestDialog
          key={shown.id}
          request={shown}
          onClose={() => {
            setOpenRequest(null);

            if (params.has('request')) {
              setParams((next) => {
                next.delete('request');
                return next;
              });
            }
          }}
        />
      ) : null}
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
    <div className={`rounded-lg px-3 py-4 text-center sm:px-4 sm:py-5 ${className ?? ''}`}>
      <p className="font-display text-3xl font-bold tabular-nums sm:text-4xl">{value}</p>
      <p className="mt-1 text-[10px] leading-[15px] font-bold tracking-wide text-ink-600 uppercase">
        {label}
      </p>
    </div>
  );
}
