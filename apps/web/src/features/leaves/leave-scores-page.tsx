import { useState } from 'react';

import { Avatar } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { PageHeader } from '@/components/ui/page-header';
import { DataTable, TableHeadRow, TableRow, Td, Th } from '@/components/ui/table';
import { useLeaveScores } from '@/data/queries';
import { cn } from '@/lib/cn';
import { formatMonth } from '@/lib/format';

/** `2026-09` for today, which is the month the page opens on. */
function currentMonth(): string {
  return new Date().toISOString().slice(0, 7);
}

function tone(score: number): 'success' | 'warning' | 'danger' {
  if (score >= 90) {
    return 'success';
  }

  return score >= 70 ? 'warning' : 'danger';
}

/**
 * Everybody's leave score for a month, worst first.
 *
 * The same shape as the attendance scores page, on purpose: somebody who has learnt to read
 * one has learnt to read the other. Each row shows the counts rather than only the total,
 * because "80" invites a dispute about the number while "one late request, one handover not
 * confirmed" is a statement about leave that can be checked against the record.
 */
export function LeaveScoresPage(): React.JSX.Element {
  const [month, setMonth] = useState(currentMonth());
  const scores = useLeaveScores(month);

  const rows = scores.data ?? [];

  return (
    <>
      <PageHeader
        title="Leave Scores"
        description="Everybody starts each month at 100. A request filed with less notice than the policy asks costs 10, a handover the manager has not confirmed 10, and refused leave taken anyway 20. Approved leave costs nothing."
      />

      <Field label="Month" className="w-full sm:w-52">
        {(props) => (
          <Input
            {...props}
            type="month"
            value={month}
            max={currentMonth()}
            onChange={(event) => {
              setMonth(event.target.value || currentMonth());
            }}
          />
        )}
      </Field>

      <Card className="overflow-hidden">
        <DataTable
          label={`Leave scores for ${formatMonth(month)}`}
          minWidth={760}
          head={
            <TableHeadRow>
              <Th className="pl-6">Employee</Th>
              <Th className="text-right">Score</Th>
              <Th className="text-right">Approved days</Th>
              <Th className="text-right">Late requests</Th>
              <Th className="text-right">Missing handovers</Th>
              <Th className="pr-6 text-right">Unapproved</Th>
            </TableHeadRow>
          }
        >
          {rows.map((row) => (
            <TableRow key={row.employee.id}>
              <Td label="Employee" className="pl-6">
                <span className="flex items-center gap-3">
                  <Avatar
                    name={row.employee.fullName}
                    src={row.employee.avatarUrl ?? undefined}
                    size={32}
                  />
                  <span className="min-w-0">
                    <span className="block text-sm font-bold text-ink-800">
                      {row.employee.fullName}
                    </span>
                    <span className="block text-xs text-ink-400">
                      {row.employee.designation ?? row.employee.department ?? '—'}
                    </span>
                  </span>
                </span>
              </Td>

              <Td label="Score" className="text-right">
                <Badge tone={tone(row.score)}>{row.score}</Badge>
              </Td>

              <Td label="Approved days" className="text-right text-ink-500 tabular-nums">
                {row.approvedDays}
              </Td>

              <Td label="Late requests" className="text-right tabular-nums">
                <span
                  className={cn(
                    row.outOfPolicyRequestCount > 0
                      ? 'font-semibold text-danger-500'
                      : 'text-ink-500',
                  )}
                >
                  {row.outOfPolicyRequestCount}
                </span>
              </Td>

              <Td label="Missing handovers" className="text-right tabular-nums">
                <span
                  className={cn(
                    row.missingHandoverCount > 0 ? 'font-semibold text-danger-500' : 'text-ink-500',
                  )}
                >
                  {row.missingHandoverCount}
                </span>
              </Td>

              <Td label="Unapproved" className="pr-6 text-right tabular-nums">
                <span
                  className={cn(
                    row.unapprovedLeaveCount > 0 ? 'font-semibold text-danger-500' : 'text-ink-500',
                  )}
                >
                  {row.unapprovedLeaveCount}
                </span>
              </Td>
            </TableRow>
          ))}
        </DataTable>

        {scores.isPending ? (
          <p role="status" className="px-6 py-10 text-center text-sm text-ink-400">
            Loading…
          </p>
        ) : rows.length === 0 ? (
          <p className="px-6 py-10 text-center text-base text-ink-400">
            Nobody to score for {formatMonth(month)}.
          </p>
        ) : null}
      </Card>
    </>
  );
}
