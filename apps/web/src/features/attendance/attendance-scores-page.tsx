import { useState } from 'react';

import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { PageHeader } from '@/components/ui/page-header';
import { DataTable, TableHeadRow, TableRow, Td, Th } from '@/components/ui/table';
import { useAttendanceScores } from '@/data/queries';
import { can } from '@/features/auth/permissions';
import { useCurrentUser } from '@/features/auth/session-context';
import { ScoreAdjustmentDialog } from '@/features/score-adjustments/score-adjustment-dialog';
import { ScoreCell } from '@/features/score-adjustments/score-cell';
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
  // Administrators only; the server refuses everybody else whatever this says.
  const canAdjust = can(useCurrentUser(), 'score:adjust');
  // Held as an id and looked up on every render, so after a save the dialog shows the row
  // the list refetched rather than the one it was opened with.
  const [adjusting, setAdjusting] = useState<string | null>(null);

  const rows = scores.data ?? [];
  const adjustingRow = rows.find((row) => row.employee.id === adjusting) ?? null;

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
              <Th className={cn('text-right', !canAdjust && 'pr-6')}>Absences</Th>
              {canAdjust ? <Th className="pr-6 text-right">Action</Th> : null}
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
                <ScoreCell
                  score={row.score}
                  calculatedScore={row.calculatedScore}
                  adjusted={row.adjusted}
                  tone={tone(row.score)}
                />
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

              <Td label="Absences" className={cn('text-right tabular-nums', !canAdjust && 'pr-6')}>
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

              {canAdjust ? (
                <Td className="pr-6 text-right">
                  <Button
                    variant="secondary"
                    size="sm"
                    aria-label={`Adjust ${row.employee.fullName}'s attendance score`}
                    onClick={() => setAdjusting(row.employee.id)}
                  >
                    Adjust
                  </Button>
                </Td>
              ) : null}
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

      {adjustingRow ? (
        <ScoreAdjustmentDialog
          scoreType="ATTENDANCE"
          score={adjustingRow}
          onClose={() => setAdjusting(null)}
        />
      ) : null}
    </>
  );
}
