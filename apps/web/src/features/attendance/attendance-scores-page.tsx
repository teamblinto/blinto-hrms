import { useState } from 'react';

import { Avatar } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { PageHeader } from '@/components/ui/page-header';
import { DataTable, TableHeadRow, TableRow, Td, Th } from '@/components/ui/table';
import { useAttendanceScores } from '@/data/queries';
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
 * Everybody's attendance score for a month.
 *
 * Ordered worst first by the server, and deliberately: this list is read to find the people
 * who need a conversation, and alphabetical order buries them among everybody who is fine.
 *
 * Each row shows the deductions rather than only the total, for the same reason the employee's
 * own card does -- "62" invites a dispute about the number, while "three late past the
 * allowance, one unexplained absence" is a statement about days that can be checked against
 * the record and answered.
 */
export function AttendanceScoresPage(): React.JSX.Element {
  const [month, setMonth] = useState(currentMonth());
  const scores = useAttendanceScores(month);

  const rows = scores.data ?? [];

  return (
    <>
      <PageHeader
        title="Attendance Scores"
        description="Everybody starts each month at 100. Late arrivals past the monthly allowance cost 10, an unexplained absence 20."
      />

      <Field label="Month" className="w-full sm:w-52">
        {(props) => (
          <Input
            {...props}
            type="month"
            value={month}
            max={currentMonth()}
            onChange={(event) => {
              // An empty value is the browser's cleared state, which would ask the server for
              // every month at once; the current one is the sensible thing to fall back to.
              setMonth(event.target.value || currentMonth());
            }}
          />
        )}
      </Field>

      <Card className="overflow-hidden">
        <DataTable
          label={`Attendance scores for ${formatMonth(month)}`}
          minWidth={720}
          head={
            <TableHeadRow>
              <Th className="pl-6">Employee</Th>
              <Th className="text-right">Score</Th>
              <Th className="text-right">Late</Th>
              <Th className="text-right">Absences</Th>
              <Th className="pr-6 text-right">Other</Th>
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

              <Td label="Late" className="text-right text-ink-500 tabular-nums">
                <span className={cn(row.excessLateCount > 0 && 'font-semibold text-danger-500')}>
                  {row.lateCount}
                </span>
                {row.excessLateCount > 0 ? (
                  <span className="block text-xs text-ink-400">
                    {`${String(row.excessLateCount)} past the ${String(row.freeLateAllowance)}`}
                  </span>
                ) : null}
              </Td>

              <Td label="Absences" className="text-right tabular-nums">
                <span
                  className={cn(
                    row.unauthorizedAbsenceCount > 0
                      ? 'font-semibold text-danger-500'
                      : 'text-ink-500',
                  )}
                >
                  {row.unauthorizedAbsenceCount}
                </span>
              </Td>

              <Td label="Other" className="pr-6 text-right text-ink-500 tabular-nums">
                {row.otherViolationCount}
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
