import clockInIcon from '@/assets/icons/clock-in.svg';
import clockOutIcon from '@/assets/icons/clock-out.svg';
import statusActive from '@/assets/icons/status-active.svg';
import workingHours from '@/assets/icons/working-hours.svg';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Icon } from '@/components/ui/icon';
import type { ArrivalVerdict, TodayStatus } from '@/data/types';
import { cn } from '@/lib/cn';
import { formatDuration } from '@/lib/format';

/**
 * The badge on your own check-in, one per verdict.
 *
 * This is where an employee learns they were late, and it is the only place they do: the Late
 * Today panel names colleagues and belongs to HR. So the three outcomes are told apart here
 * rather than collapsed -- being inside the grace period is not the same as being on time,
 * and being told "On Time" on a morning the policy recorded as grace teaches somebody their
 * arrival was earlier than it was.
 *
 * Solid fills, matching the design's pills rather than the tinted badges used in tables: this
 * card is read at a glance from across a phone screen.
 */
const ARRIVAL_BADGE: Record<ArrivalVerdict, { label: string; className: string }> = {
  grace: { className: 'bg-warning-600 text-white', label: 'Within Grace' },
  late: { className: 'bg-danger-500 text-white', label: 'Late' },
  'on-time': { className: 'bg-success-600 text-white', label: 'On Time' },
  // No verdict on the record. Saying nothing beats guessing, and guessing here meant "Late".
  unknown: {
    className: 'bg-surface-subtle text-ink-600 ring-1 ring-line-300',
    label: 'Checked In',
  },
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
  /*
   * Two different questions, and conflating them is what broke coming back from lunch.
   *
   * `arrived` is a fact about the day -- the first clock-in -- and it never becomes false
   * again. `working` is whether a session is open right now. The badge follows the first, the
   * buttons follow the second: a day may hold any number of sessions, of which the record
   * keeps the first arrival and the last departure.
   *
   * Reading the buttons off `arrived` meant that clocking out left neither button on the
   * card. The server would have accepted the next clock-in perfectly happily -- there was
   * simply nothing left to press.
   */
  const arrived = status.checkInAt !== null;
  const working = status.active;
  const departed = status.checkOutAt !== null;
  const arrival = ARRIVAL_BADGE[status.arrival];

  return (
    /*
      A named region, not just a card.

      The arrival verdict now appears twice on the dashboard — once as a glance on the hero
      tile and once here with the time and the minutes beside it, which is what the design
      asks for. That makes "is the employee told they were within grace" a question about a
      particular panel rather than about the page, and a landmark is what lets both a screen
      reader and a test address this one.
    */
    <Card
      role="region"
      aria-labelledby="today-status-heading"
      className={cn('flex flex-col', className)}
    >
      <div className="flex h-full flex-col gap-6 p-5 sm:p-6">
        <div className="flex flex-col gap-2">
          <h2
            id="today-status-heading"
            className="font-display text-xl leading-tight font-semibold tracking-tight text-ink-900 sm:text-2xl"
          >
            Today’s Status
          </h2>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="flex items-center gap-2 text-base text-ink-500">
              <Icon src={workingHours} size={16} />
              <span>Working Hours:</span>
              <strong className="font-medium text-ink-900">{status.workingHours}</strong>
            </p>
            <p className="flex items-center gap-3 text-base text-ink-500">
              <span>Status:</span>
              <span className="inline-flex items-center gap-1 rounded-lg border border-line-200 bg-white py-1 pr-2 pl-1 text-sm text-ink-500">
                <Icon src={statusActive} size={16} className={cn(!status.active && 'grayscale')} />
                {status.active ? 'Active' : 'Away'}
              </span>
            </p>
          </div>
        </div>

        <ul className="flex flex-1 flex-col gap-4">
          <ClockRow
            icon={clockInIcon}
            title="Check In"
            detail={status.checkInAt ?? 'Not Yet'}
            // The row that still needs doing is the one drawn in brand colours: this one
            // whenever there is no session open, Check Out while there is.
            highlighted={!working}
            trailing={
              <div className="flex shrink-0 flex-col items-end gap-2">
                {arrived ? (
                  <span
                    className={cn(
                      'rounded-full px-4 py-2 text-xs font-medium whitespace-nowrap',
                      arrival.className,
                    )}
                  >
                    {arrival.label}
                  </span>
                ) : null}
                {/*
                    How late, directly under the word Late. Measured from "Late after", so the
                    grace period the policy grants is not charged back -- the same figure, from
                    the same calculation, that HR reads on their own panel. Rendered only when
                    there is one, which is only ever on a late day.
                  */}
                {arrived && status.minutesLate !== null ? (
                  <span className="text-xs font-semibold text-danger-700 tabular-nums">
                    {`${formatDuration(status.minutesLate)} late`}
                  </span>
                ) : null}

                {/*
                  Offered whenever no session is open, which after a clock-out is the whole
                  point: lunch, an errand, a second shift. The wording changes because the
                  first press of the day starts it and the rest resume it, and a button still
                  saying "Check In" beside a recorded arrival time reads like the morning's
                  press never took.
                */}
                {working ? null : (
                  <Button size="sm" className="shrink-0 rounded-2xl" onClick={onCheckIn}>
                    {arrived ? 'Check In Again' : 'Check In'}
                  </Button>
                )}
              </div>
            }
          />
          <ClockRow
            icon={clockOutIcon}
            title="Check Out"
            detail={status.checkOutAt ?? 'Not Yet'}
            highlighted={working}
            trailing={
              working ? (
                <Button size="sm" className="shrink-0 rounded-2xl" onClick={onCheckOut}>
                  Check Out
                </Button>
              ) : departed ? (
                /*
                  The last session, closed. Not a claim that the day is over -- the row above
                  offers the way back in -- which is why the time beside it is the one that
                  matters and this only says the clock is stopped.
                */
                <span className="shrink-0 rounded-full bg-success-600 px-4 py-2 text-xs font-medium whitespace-nowrap text-white">
                  Clocked Out
                </span>
              ) : (
                <Button size="sm" className="shrink-0 rounded-2xl" onClick={onCheckOut} disabled>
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
        'flex flex-1 flex-wrap items-center gap-4 rounded-2xl border p-4 transition-colors duration-200',
        highlighted ? 'border-brand-500 bg-brand-50' : 'border-line-200 bg-white',
      )}
    >
      <span className="flex size-10 shrink-0 items-center justify-center rounded-[10px] border border-line-200 bg-white shadow-card">
        <Icon src={icon} size={20} />
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-base font-medium text-ink-900">{title}</p>
        <p className="truncate text-sm text-ink-500">{detail}</p>
      </div>
      {trailing}
    </li>
  );
}
