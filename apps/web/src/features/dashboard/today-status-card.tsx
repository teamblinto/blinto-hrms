import checkCircle from '@/assets/icons/check-circle-green.svg';
import checkInIcon from '@/assets/icons/check-in.svg';
import checkOutIcon from '@/assets/icons/check-out.svg';
import stopwatch from '@/assets/icons/stopwatch.svg';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardHeader } from '@/components/ui/card';
import { Icon } from '@/components/ui/icon';
import type { ArrivalVerdict, TodayStatus } from '@/data/types';
import { cn } from '@/lib/cn';
import { formatDuration } from '@/lib/format';

/**
 * The badge on your own check-in, one per verdict.
 *
 * This is where an employee learns they were late, and it is the only place they do: the
 * Late Today panel names colleagues and belongs to HR. So the three outcomes are told apart
 * here rather than collapsed -- being inside the grace period is not the same as being on
 * time, and being told "On Time" on a morning the policy recorded as grace teaches somebody
 * their arrival was earlier than it was.
 *
 * Solid fills, matching the "Completed" badge on the row below rather than the pale pills
 * used in tables: this card is read at a glance from across a phone screen.
 */
const ARRIVAL_BADGE: Record<ArrivalVerdict, { label: string; className: string }> = {
  'on-time': { label: 'On Time', className: 'bg-success-600 text-white' },
  grace: { label: 'Within Grace', className: 'bg-warning-600 text-white' },
  late: { label: 'Late', className: 'bg-red-200 text-green-500 ' },
  // No verdict on the record. Saying nothing beats guessing, and guessing here meant "Late".
  unknown: { label: 'Checked In', className: '' },
};

export interface TodayStatusCardProps {
  status: TodayStatus;
  onCheckIn: () => void;
  onCheckOut: () => void;
  className?: string;
}

export function TodayStatusCard({
  className,
  onCheckIn,
  onCheckOut,
  status,
}: TodayStatusCardProps): React.JSX.Element {
  const checkedIn = status.checkInAt !== null;
  const checkedOut = status.checkOutAt !== null;

  return (
    <Card className={className}>
      <div className="flex h-full flex-col p-6">
        <CardHeader title="Today’s Status" size="lg" />

        <div className="mt-4 flex flex-wrap items-center justify-between gap-4">
          <p className="flex items-center gap-2 text-base text-ink-700">
            <Icon src={stopwatch} size={16} />
            <span>Working Hours:</span>
            <strong className="font-semibold text-ink-800">{status.workingHours}</strong>
          </p>
          <p className="flex items-center gap-2 text-base text-ink-700">
            <span>Status:</span>
            <Badge tone="success" className="gap-1 px-2.5">
              <Icon src={checkCircle} size={12} />
              {status.active ? 'Active' : 'Away'}
            </Badge>
          </p>
        </div>

        <ul className="mt-6 flex flex-col gap-4">
          <ClockRow
            icon={checkInIcon}
            title="Check In"
            detail={status.checkInAt ?? 'Not Yet'}
            highlighted={!checkedIn}
            trailing={
              checkedIn ? (
                <div className="flex flex-col items-end gap-1">
                  <Badge
                    tone={status.arrival === 'unknown' ? 'neutral' : 'success'}
                    className={ARRIVAL_BADGE[status.arrival].className}
                  >
                    {ARRIVAL_BADGE[status.arrival].label}
                  </Badge>
                  {/*
                    How late, directly under the word Late.
                    Measured from "Late after", so the grace period the policy grants is not
                    charged back -- the same figure, from the same calculation, that HR reads
                    on their own panel. Rendered only when there is one, which is only ever
                    on a late day.
                  */}
                  {status.minutesLate === null ? null : (
                    <span className="text-xs font-semibold text-danger-700 tabular-nums">
                      {`${formatDuration(status.minutesLate)} late`}
                    </span>
                  )}
                </div>
              ) : (
                <Button size="sm" onClick={onCheckIn}>
                  Check In
                </Button>
              )
            }
          />
          <ClockRow
            icon={checkOutIcon}
            title="Check Out"
            detail={status.checkOutAt ?? 'Not Yet'}
            highlighted={checkedIn && !checkedOut}
            trailing={
              checkedOut ? (
                <Badge tone="success" className="bg-success-600 text-white">
                  Completed
                </Badge>
              ) : (
                <Button size="sm" onClick={onCheckOut} disabled={!checkedIn}>
                  Check Out
                </Button>
              )
            }
          />
        </ul>
      </div>
    </Card>
  );
}

interface ClockRowProps {
  icon: string;
  title: string;
  detail: string;
  highlighted: boolean;
  trailing: React.ReactNode;
}

function ClockRow({
  detail,
  highlighted,
  icon,
  title,
  trailing,
}: ClockRowProps): React.JSX.Element {
  return (
    <li
      className={cn(
        'flex flex-wrap items-center justify-between gap-4 rounded-xl border p-4 transition-colors',
        highlighted ? 'border-brand-500 bg-brand-50/60' : 'border-line-400 bg-white',
      )}
    >
      <div className="flex items-center gap-4">
        <span className="flex size-10 items-center justify-center rounded-lg bg-brand-50">
          <Icon src={icon} size={20} />
        </span>
        <div>
          <p className="text-base font-semibold text-ink-800">{title}</p>
          <p className="text-sm text-ink-300">{detail}</p>
        </div>
      </div>
      {trailing}
    </li>
  );
}
