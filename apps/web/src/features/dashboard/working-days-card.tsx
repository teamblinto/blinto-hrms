import { Badge } from '@/components/ui/badge';
import { Card, CardHeader } from '@/components/ui/card';
import { DataTable, TableHeadRow, TableRow, Td, Th } from '@/components/ui/table';
import type { WorkingDay } from '@/data/types';
import { formatShortDate } from '@/lib/format';

export interface WorkingDaysCardProps {
  days: WorkingDay[];
  className?: string;
}

export function WorkingDaysCard({ className, days }: WorkingDaysCardProps): React.JSX.Element {
  return (
    <Card className={className}>
      <div className="flex h-full flex-col p-6">
        <CardHeader title="Last 5 Working Days" size="lg" />

        <DataTable
          label="Attendance for the last five working days"
          minWidth={480}
          className="mt-6"
          head={
            <TableHeadRow>
              <Th variant="strong" className="px-0">
                Day
              </Th>
              <Th variant="strong">Clock In</Th>
              <Th variant="strong">Clock Out</Th>
              <Th variant="strong">Status</Th>
            </TableHeadRow>
          }
        >
          {days.map((day) => (
            <TableRow key={day.weekday} className="border-b-0">
              <Td label="Day" className="px-0">
                <span className="block font-semibold text-ink-800">{day.weekday}</span>
                <span className="block text-sm text-ink-400">{formatShortDate(day.date)}</span>
              </Td>
              <Td label="Clock in">{day.clockIn}</Td>
              <Td label="Clock out">{day.clockOut}</Td>
              <Td label="Status">
                <Badge tone={day.status === 'Present' ? 'success' : 'warning'}>{day.status}</Badge>
              </Td>
            </TableRow>
          ))}
        </DataTable>
      </div>
    </Card>
  );
}
