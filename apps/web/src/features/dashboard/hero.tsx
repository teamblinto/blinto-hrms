import { canApplyLeave, canManage, clock, fmt, RESULT_LABEL } from '@repo/domain';
import type { TodayStatus } from '@repo/types';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';

import { useNavCounts } from '@/app/shell-data';
import { Avatar } from '@/design/avatar';
import { Chip, type ChipKind } from '@/design/chip';
import { Icon, type IconName } from '@/design/icons';
import { ClockCard, useTodayStatus, useWorkforceClock } from '@/features/attendance';
import { useActor, useSession } from '@/features/auth';
import { useLeaveOverview } from '@/features/leave';
import { useNowMinutes, useToday } from '@/lib/clock';

import { firstName } from '@/lib/first-name';

function Tile({
  label,
  icon,
  href,
  children,
}: {
  label: string;
  icon: IconName;
  href: string;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <Link className="htile" to={href}>
      <span>{label}</span>
      <Icon name={icon} />
      <p>{children}</p>
    </Link>
  );
}

/** Today's attendance tile value (home.js:61). */
export function TodayValue({ today }: { today: TodayStatus | undefined }): React.JSX.Element {
  const day = today?.day;
  const inAt = day?.clockIn ?? null;
  if (!day || inAt === null)
    return <b>{day?.status === 'leave' ? 'On leave' : 'Not clocked in'}</b>;
  const late = day.status === 'warn' || day.status === 'bad';
  const label = RESULT_LABEL[day.result];
  const kind: ChipKind =
    label === 'Grace time'
      ? 'info'
      : day.status === 'ok' || late
        ? (day.status as ChipKind)
        : 'neutral';

  return (
    <>
      <b>{clock(inAt)}</b> <Chip kind={kind}>{late ? 'Late' : label}</Chip>
    </>
  );
}

/** "Present today" (home.js:62): people clocked in of all staff today. HR-family only. */
function PresentTile(): React.JSX.Element {
  const rows = useWorkforceClock().data ?? [];

  return (
    <Tile label="Present today" icon="team" href="/team-attendance">
      <b>{rows.filter((r) => r.day.clockIn !== null).length}</b>/{rows.length}
    </Tile>
  );
}

/** "Waiting for you" (screens.js:24-28): leave requests and corrections I can decide. */
function WaitTile(): React.JSX.Element {
  const { team, teamattendance } = useNavCounts();
  const link = (n: number, label: string, full: string, href: string) => (
    <Link to={href} className={n ? '' : 'zero'} aria-label={`${String(n)} ${full} waiting for you`}>
      <b>{n}</b>
      {label}
    </Link>
  );

  return (
    <div className="htile wtile">
      <span>Waiting for you</span>
      <Icon name="warning" />
      <p>
        {link(team, 'Leave', team === 1 ? 'leave request' : 'leave requests', '/team')}
        {link(
          teamattendance,
          teamattendance === 1 ? 'Correction' : 'Corrections',
          teamattendance === 1 ? 'correction' : 'corrections',
          '/team-attendance',
        )}
      </p>
    </div>
  );
}

function LeaveTile({ label }: { label: string }): React.JSX.Element {
  const { user } = useSession();
  const balances = useLeaveOverview(user.id).data?.balances ?? [];
  const sum = (k: 'left' | 'total') => balances.reduce((n, b) => n + b[k], 0);

  return (
    <div className="htile hleave">
      <Link to="/leaves">{label}</Link>
      <Icon name="calendar" />
      <p>
        <span>
          <b>{sum('left')}</b>/{sum('total')}
        </span>
      </p>
    </div>
  );
}

function LateTile({ today }: { today: TodayStatus | undefined }): React.JSX.Element {
  const lt = today?.lateCountThisMonth ?? 0;
  const limit = today?.officeTime.monthlyLateLimit ?? 0;

  return (
    <Tile label="Monthly late allowance" icon="warning" href="/attendance">
      <span>
        <b>{lt}</b>/{limit}
      </span>{' '}
      {!today ? null : lt > limit ? (
        <Chip kind="bad">Over, HR review</Chip>
      ) : lt === limit ? (
        <Chip kind="warn">None left</Chip>
      ) : (
        <Chip kind="ok">{`${String(limit - lt)} left`}</Chip>
      )}
    </Tile>
  );
}

/** The dashboard hero (home.js:58-65): greeting, clock card and tiles. */
export function Hero(): React.JSX.Element {
  const { user } = useSession();
  const actor = useActor();
  const staff = canManage(actor);
  const today = useToday();
  const now = useNowMinutes();
  const status = useTodayStatus().data;

  return (
    <>
      <i className="hbox" aria-hidden="true" />
      <div className="hwho">
        <Avatar person={user} size="lg" />
        <div>
          <p>{fmt(today, { weekday: 'long', month: 'long', day: 'numeric' })}</p>
          <h1>
            Good {now < 720 ? 'morning' : 'afternoon'}, {firstName(user.fullName)}
          </h1>
        </div>
      </div>
      <ClockCard />
      <div className="htiles">
        <Tile label="Today's attendance" icon="clock" href="/attendance">
          <TodayValue today={status} />
        </Tile>
        {staff ? (
          <>
            <PresentTile />
            <WaitTile />
            {canApplyLeave(actor) ? <LeaveTile label="Your leave balance" /> : null}
          </>
        ) : (
          <>
            <LeaveTile label="Leave balance" />
            <LateTile today={status} />
          </>
        )}
      </div>
    </>
  );
}
