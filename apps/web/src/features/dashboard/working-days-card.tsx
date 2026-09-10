import { Card } from '@/components/ui/card';
import { DataTable, TableHeadRow, TableRow, Td, Th } from '@/components/ui/table';
import type { WorkingDay } from '@/data/types';
import { cn } from '@/lib/cn';

/**
 * The pill in the status column.
 *
 * Solid fills rather than the tinted badges used in tables: this column is three words wide
 * and is read by scanning down it, so the colour has to carry at a glance. Absent and Leave
 * are told apart because they are different facts — one is unexplained, the other is not, and
 * an amber pill for both would hide the distinction the row exists to make.
 */
const STATUS_PILL: Record<WorkingDay['status'], string> = {
  Absent: 'bg-danger-500 text-white',
  Leave: 'bg-warning-600 text-white',
  Present: 'bg-success-600 text-white',
};

export interface WorkingDaysCardProps {
  days: WorkingDay[];
  className?: string;
}

export function WorkingDaysCard({ className, days }: WorkingDaysCardProps): React.JSX.Element {
  return (
    <Card className={cn('flex flex-col', className)}>
      <div className="flex h-full flex-col p-5 sm:p-6">
        <h2 className="font-display text-xl font-bold tracking-tight text-ink-900 sm:text-[22px]">
          Last 5 Working Days
        </h2>

        {/*
          Four columns in roughly a third of the content column, which is what sharing a row
          with two other cards leaves. The table's own `px-4` cells spend 128px on padding
          alone and pushed the Status column out of view behind a scrollbar.

          The padding is narrowed through descendant variants rather than by passing `px-2`
          to each cell. `cn` is a plain joiner with no tailwind-merge, so `px-2` and `px-4`
          would both survive into the class list and the winner would be whichever Tailwind
          happened to emit last — while `[&_td]:px-2` is a descendant selector and outranks
          the utility outright. The mobile card layout is untouched either way: its rules in
          `styles.css` carry `!important`.
        */}
        <DataTable
          label="Attendance for the last five working days"
          minWidth={280}
          className="mt-4 [&_td]:px-2 [&_td]:py-3 [&_td]:text-sm [&_th]:px-2 [&_td:first-child]:pl-0 [&_th:first-child]:pl-0"
          head={
            <TableHeadRow>
              <Th variant="strong">Day</Th>
              <Th variant="strong" className="text-center">
                Clock In
              </Th>
              <Th variant="strong" className="text-center">
                Clock Out
              </Th>
              <Th variant="strong" className="text-center">
                Status
              </Th>
            </TableHeadRow>
          }
        >
          {days.map((day) => (
            <TableRow key={day.isoDate} className="border-b-0">
              <Td label="Day">
                <span className="block font-medium text-ink-900">{day.weekday}</span>
                <span className="block text-xs text-ink-400">{day.dateLabel}</span>
              </Td>
              <Td label="Clock in" className="text-center text-ink-900 md:text-center">
                {day.clockIn}
              </Td>
              <Td label="Clock out" className="text-center text-ink-900 md:text-center">
                {day.clockOut}
              </Td>
              <Td label="Status" className="md:text-center">
                <span
                  className={cn(
                    'inline-flex w-full items-center justify-center rounded-full px-2 py-1 text-xs font-medium',
                    STATUS_PILL[day.status],
                  )}
                >
                  {day.status}
                </span>
              </Td>
            </TableRow>
          ))}
        </DataTable>
      </div>
    </Card>
  );
}
