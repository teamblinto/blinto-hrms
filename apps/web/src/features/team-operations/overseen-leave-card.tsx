import { useState } from 'react';

import { Avatar } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { SectionHeading } from '@/components/ui/page-header';
import { DataTable, TableHeadRow, TableRow, Td, Th } from '@/components/ui/table';
import { toLeaveRequest } from '@/data/adapters';
import { useOverseenLeave } from '@/data/queries';
import type { LeaveRequest } from '@/data/types';
import { LeaveRequestDialog } from '@/features/leaves/leave-request-dialog';
import { describeDuration } from '@/features/leaves/leave-duration';
import { formatShortDate } from '@/lib/format';

/**
 * Approved leave the reader oversees.
 *
 * The manager's view of their reports' leave: who is away when, and a way into each one to
 * suggest other dates. Handover tracking is disabled, so there is no question to answer in
 * the row any more -- only the leave itself.
 */
export function OverseenLeaveCard(): React.JSX.Element | null {
  const overseen = useOverseenLeave();
  const [open, setOpen] = useState<LeaveRequest | null>(null);

  const rows = (overseen.data ?? []).map(toLeaveRequest);

  /*
   * Absent entirely when there is nothing to oversee, rather than a card that says so.
   *
   * An empty panel here is a standing announcement that there is nothing to announce, and it
   * sits above the report and the roster somebody actually came for. A failed load is the
   * one thing still shown, because silence would read as "nothing to oversee" when the
   * truth is "could not find out".
   */
  if (!overseen.isError && (overseen.isPending || rows.length === 0)) {
    return null;
  }

  return (
    <Card className="overflow-hidden">
      <SectionHeading
        className="px-6 pt-6"
        title="Leave You Oversee"
        description="Approved leave for the people who report to you. Open a row to suggest other dates."
      />

      <DataTable
        label="Approved leave you oversee"
        minWidth={820}
        className="mt-4"
        head={
          <TableHeadRow>
            <Th className="pl-6 text-lg">Employee</Th>
            <Th className="text-lg">Leave</Th>
            <Th className="text-lg">Dates</Th>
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
              <span className="block text-ink-800">{describeDuration(request)}</span>
              <span className="block text-sm text-ink-400">
                {`${formatShortDate(request.startDate)} - ${formatShortDate(request.endDate)}`}
              </span>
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

      {open ? (
        <LeaveRequestDialog key={open.id} request={open} onClose={() => setOpen(null)} />
      ) : null}
    </Card>
  );
}
