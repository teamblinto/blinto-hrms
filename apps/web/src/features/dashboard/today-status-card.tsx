import checkCircle from '@/assets/icons/check-circle-green.svg';
import checkInIcon from '@/assets/icons/check-in.svg';
import checkOutIcon from '@/assets/icons/check-out.svg';
import stopwatch from '@/assets/icons/stopwatch.svg';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardHeader } from '@/components/ui/card';
import { Icon } from '@/components/ui/icon';
import type { TodayStatus } from '@/data/types';
import { cn } from '@/lib/cn';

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
                <Badge tone="success" className="bg-success-600 text-white">
                  {status.onTime ? 'On Time' : 'Late'}
                </Badge>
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
