import { clock, finalBy, hm, isLate, span } from '@repo/domain';
import type { TodayStatus } from '@repo/types';
import { Link } from 'react-router-dom';

import { useDialog } from '@/app/dialog-url';
import { Button } from '@/design/button';
import { Call } from '@/design/call';
import { Chip } from '@/design/chip';
import { useConfirm } from '@/design/confirm-context';
import { Icon } from '@/design/icons';
import { Mark } from '@/design/logo';
import { useToast } from '@/design/toast-context';
import { useSession } from '@/features/auth';
import { ApiError } from '@/lib/api-client';
import { useNowMinutes, useNowSeconds } from '@/lib/clock';

import { useClockIn, useClockOut, useTodayStatus } from './api';

/** The live `h:mm:ss AM` clock (clock.js:7-11). */
function LiveClock(): React.JSX.Element {
  const s = useNowSeconds();
  const [time = '', ap = ''] = clock(Math.floor(s / 60)).split(' ');

  return (
    <p className="cc-now" role="timer" aria-label="Current time" aria-live="off">
      {time}
      <small>:{String(s % 60).padStart(2, '0')}</small> <span>{ap}</span>
    </p>
  );
}

/** The late banner and correction status under the button (clock.js:27-30, D12). */
function LateBanner({ t, fixHref }: { t: TodayStatus; fixHref: string }): React.JSX.Element | null {
  const { user } = useSession();
  const reviewer = finalBy(user);
  const a = t.day;
  const fix = t.correctionToday;
  const L = t.officeTime.monthlyLateLimit;
  const lt = t.lateCountThisMonth;

  if (fix?.status === 'PENDING')
    return (
      <Call kind="info">
        {fix.kind === 'EXCEPTION'
          ? `Exception request sent. Waiting for ${reviewer}.`
          : `Correction to ${clock(fix.requestedIn ?? 0)} sent. Waiting for ${reviewer}.`}
      </Call>
    );
  if (fix?.status === 'REJECTED')
    return (
      <Call kind="bad" className="latefix">
        Correction rejected. {fix.decisionNote}
      </Call>
    );
  if (!isLate(a.status) || !a.canRequestCorrection) return null;
  const why =
    a.status === 'bad'
      ? `Arrival after ${clock(t.officeTime.latestArrival)}. ${reviewer} reviews it.`
      : lt > L
        ? `The ${String(L)} monthly late allowances are used, so ${reviewer} will review.`
        : `${String(lt)} of ${String(L)} late allowances used this month.`;

  return (
    <div className="call latefix">
      <Icon name="warning" size={16} />
      <span>
        <b>You clocked in late.</b> {why}{' '}
        <Link className="fixask" to={fixHref}>
          Request correction
        </Link>
      </span>
    </div>
  );
}

/** "Today's status" clock in / out card (clock.js:24-35, SPEC §7.3). */
export function ClockCard(): React.JSX.Element | null {
  const { data: t } = useTodayStatus();
  const now = useNowMinutes();
  const dialog = useDialog();
  const confirm = useConfirm();
  const toast = useToast();
  const clockIn = useClockIn();
  const clockOut = useClockOut();

  if (!t) return null;
  const a = t.day;
  const leave = a.status === 'leave';
  const done = a.clockIn !== null && !a.live;
  const active = !leave && !done;
  const fixHref = dialog.href('correct', { id: a.date });
  const worked =
    a.clockIn === null ? 0 : a.live ? span(a.clockIn, now, t.officeTime) : (a.workedMinutes ?? 0);
  const fail = (e: unknown) => {
    toast(e instanceof ApiError ? e.message : 'Something went wrong. Try again.');
  };

  const onClick = async () => {
    if (a.clockIn === null) {
      try {
        const r = await clockIn.mutateAsync();
        const at = clock(r.day.clockIn ?? now);
        toast(
          isLate(r.day.status)
            ? `Clocked in late at ${at}${r.day.canRequestCorrection ? '. You can request a correction.' : ''}`
            : `Clocked in at ${at}`,
        );
      } catch (e) {
        fail(e);
      }
      return;
    }
    // Clocking out before the shift ends asks first; on time or later it just clocks out (app.js:75-77).
    const left = t.officeTime.end - now;
    if (
      left > 0 &&
      !(await confirm({
        title: 'Clock out early?',
        text: `Your shift ends at ${clock(t.officeTime.end)}. You are leaving ${hm(left).replace(/^0h /, '')} early, at ${clock(now)}. You can't clock back in today.${a.canRequestCorrection ? ' If this is a mistake, request a correction.' : ''}`,
        yes: 'Clock out early',
        cls: 'pri',
      }))
    )
      return;
    try {
      const r = await clockOut.mutateAsync();
      toast(`Clocked out at ${clock(r.day.clockOut ?? now)}`);
    } catch (e) {
      fail(e);
    }
  };

  return (
    <section className={`card clockcard ${active ? 'act' : ''}`} aria-label="Clock in and out">
      {active ? <Mark className="hmark" /> : null}
      <div className="cc-act">
        <header>
          <h2>Today&apos;s status</h2>
          <Chip kind={a.clockIn !== null && !done ? 'ok' : 'neutral'}>
            {leave
              ? 'On leave'
              : a.clockIn === null
                ? 'Not clocked in'
                : done
                  ? `Clocked out at ${a.clockOut === null ? '' : clock(a.clockOut)}`
                  : 'Clocked in'}
          </Chip>
        </header>
        <div className="cc-time">
          <LiveClock />
          <p className="cc-work">
            {a.clockIn !== null ? (
              <>
                Working hours <b>{hm(worked)}</b>
                {a.canRequestCorrection && !isLate(a.status) ? (
                  <>
                    {' '}
                    <Link className="link" to={fixHref}>
                      Correct time
                    </Link>
                  </>
                ) : null}
              </>
            ) : (
              `Shift ${clock(t.officeTime.start)} to ${clock(t.officeTime.end)}`
            )}
          </p>
        </div>
        {active ? (
          <Button
            cls="cc-btn"
            disabled={clockIn.isPending || clockOut.isPending}
            onClick={() => {
              void onClick();
            }}
          >
            {a.clockIn === null ? 'Clock in' : 'Clock out'}
          </Button>
        ) : null}
        <LateBanner t={t} fixHref={fixHref} />
      </div>
    </section>
  );
}
