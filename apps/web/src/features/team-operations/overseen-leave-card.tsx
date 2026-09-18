import { useState } from 'react';

import { Avatar } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { SectionHeading } from '@/components/ui/page-header';
import { EmptyState } from '@/components/ui/states';
import { DataTable, TableHeadRow, TableRow, Td, Th } from '@/components/ui/table';
import { toLeaveRequest } from '@/data/adapters';
import { useOverseenLeave, useSetLeaveHandover } from '@/data/queries';
import type { LeaveRequest } from '@/data/types';
import { LeaveRequestDialog } from '@/features/leaves/leave-request-dialog';
import { useToast } from '@/components/ui/toast-context';
import { ApiError } from '@/lib/api-client';
import { formatShortDate } from '@/lib/format';

/**
 * Approved leave the reader oversees, with the handover answered in the row.
 *
 * This is the manager's counterpart to the approval queue above it, and it exists because
 * leave that approves itself never passes through that queue: without a list of its own, the
 * only trace of it would be a bell notification and a row on somebody else's Leaves page.
 * The handover question is theirs to answer and this is where it is asked -- inline, because
 * the answer is one of two words and opening a dialog to say "yes" is friction on the thing
 * the score depends on.
 */
export function OverseenLeaveCard(): React.JSX.Element {
  const overseen = useOverseenLeave();
  const setHandover = useSetLeaveHandover();
  const toast = useToast();
  const [open, setOpen] = useState<LeaveRequest | null>(null);

  const rows = (overseen.data ?? []).map(toLeaveRequest);

  function mark(request: LeaveRequest, done: boolean): void {
    setHandover.mutate(
      { id: request.id, done },
      {
        onError: (error) => {
          toast.error('Handover not recorded', {
            description: error instanceof ApiError ? error.message : 'Please try again.',
          });
        },
        onSuccess: () => {
          toast.success(done ? 'Handover confirmed' : 'Handover marked as missing', {
            description: done
              ? `${request.employeeName} gets the ten points back on their leave score.`
              : `It costs ${request.employeeName} ten points until it is confirmed.`,
          });
        },
      },
    );
  }

  return (
    <Card className="overflow-hidden">
      <SectionHeading
        className="px-6 pt-6"
        title="Leave You Oversee"
        description="Approved leave for the people who report to you. Confirm the handover here; open a row to suggest other dates or call it off."
      />

      <DataTable
        label="Approved leave you oversee"
        minWidth={900}
        className="mt-4"
        head={
          <TableHeadRow>
            <Th className="pl-6 text-lg">Employee</Th>
            <Th className="text-lg">Leave</Th>
            <Th className="text-lg">Dates</Th>
            <Th className="text-lg">Handed over?</Th>
            <Th className="pr-6 text-lg">Action</Th>
          </TableHeadRow>
        }
      >
        {rows.map((request) => (
          <TableRow key={request.id}>
            <Td label="Employee" className="pl-6">
              <span className="flex items-center gap-3">
                <Avatar name={request.employeeName} size={32} />
                <span className="block text-sm font-bold text-ink-800">{request.employeeName}</span>
              </span>
            </Td>
            <Td label="Leave" className="text-ink-500">
              <span className="flex flex-wrap items-center gap-2">
                {request.label}
                {request.autoApproved ? <Badge tone="brand">By policy</Badge> : null}
                {request.proposal?.outcome === 'PENDING' ? (
                  <Badge tone="warning">Awaiting their answer</Badge>
                ) : null}
              </span>
            </Td>
            <Td label="Dates">
              <span className="block text-ink-800">
                {`${String(request.durationDays)} ${request.durationDays === 1 ? 'Day' : 'Days'}`}
              </span>
              <span className="block text-sm text-ink-400">
                {`${formatShortDate(request.startDate)} - ${formatShortDate(request.endDate)}`}
              </span>
            </Td>
            <Td label="Handed over?">
              {request.handover ? (
                <fieldset
                  className="flex flex-wrap items-center gap-4"
                  disabled={setHandover.isPending}
                >
                  <legend className="sr-only">
                    {`Was ${request.employeeName}’s work handed over?`}
                  </legend>
                  <label className="flex items-center gap-2 text-sm text-ink-800">
                    <input
                      type="radio"
                      name={`handover-${request.id}`}
                      className="size-4 accent-brand-500"
                      checked={request.handover.done}
                      onChange={() => mark(request, true)}
                    />
                    Yes
                  </label>
                  <label className="flex items-center gap-2 text-sm text-ink-800">
                    <input
                      type="radio"
                      name={`handover-${request.id}`}
                      className="size-4 accent-brand-500"
                      checked={!request.handover.done}
                      onChange={() => mark(request, false)}
                    />
                    No
                  </label>
                </fieldset>
              ) : (
                <span className="text-sm text-ink-400">Not needed</span>
              )}
            </Td>
            <Td className="pr-6">
              <Button variant="secondary" size="sm" onClick={() => setOpen(request)}>
                Manage
              </Button>
            </Td>
          </TableRow>
        ))}
      </DataTable>

      {overseen.isError ? (
        <p role="alert" className="px-6 pb-4 text-sm text-danger-500">
          Could not load the leave you oversee. Refresh to try again.
        </p>
      ) : null}

      {!overseen.isPending && !overseen.isError && rows.length === 0 ? (
        <EmptyState
          title="No approved leave to oversee"
          description="Leave that approves itself under the notice policy, and leave you approve, appears here with its handover."
        />
      ) : null}

      {open ? (
        <LeaveRequestDialog key={open.id} request={open} onClose={() => setOpen(null)} />
      ) : null}
    </Card>
  );
}
