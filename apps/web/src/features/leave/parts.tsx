import { statusChipKind, typeLabel } from '@repo/domain';
import type { BalanceRow, LeaveStatus, PolicyCell, Urgency } from '@repo/types';
import { Link } from 'react-router-dom';

import { Chip } from '@/design/chip';

const dd = (n: number): string => `${String(n)} ${n === 1 ? 'day' : 'days'}`;
const pct = (n: number, t: number): number => Math.max(0, (n / (t || 1)) * 100);

/** `balanceRows(b)` (leave.js:16-19): one bar per balance type. */
export function BalanceRows({ rows }: { rows: readonly BalanceRow[] }): React.JSX.Element {
  return (
    <>
      {rows.map((x) => {
        const name = typeLabel(x.type);
        const short = name.replace(/ leave$/, '');
        return (
          <div key={x.type} className={`lb-${x.type.toLowerCase()}`}>
            <div className="row">
              <span>{name}</span>
              <span>
                <b>{x.over ? `${dd(x.over)} over` : `${dd(x.left)} left`}</b>
              </span>
            </div>
            <div
              className="bar lbar"
              role="img"
              aria-label={`${short}: ${String(x.left)} of ${String(x.total)} days left${x.pending ? `, ${String(x.pending)} pending` : ''}`}
            >
              <i style={{ width: `${String(pct(x.left, x.total))}%` }} />
            </div>
            <div className="lnote">
              <span>
                {x.used + x.booked} of {x.total} taken
              </span>
              {x.pending ? <span className="lpend">{dd(x.pending)} pending</span> : null}
            </div>
          </div>
        );
      })}
    </>
  );
}

/** `statusChip(r)` (leave.js:14). */
export const StatusChip = ({
  status,
  text,
}: {
  status: LeaveStatus;
  text: string;
}): React.JSX.Element => <Chip kind={statusChipKind(status)}>{text}</Chip>;

/** `reasonChip(r)` (ui.js:55): Emergency / Sickness after the type. */
export function ReasonChip({ urgency }: { urgency: Urgency }): React.JSX.Element | null {
  if (urgency === 'EMERGENCY')
    return (
      <>
        {' '}
        <Chip kind="bad">Emergency</Chip>
      </>
    );
  if (urgency === 'SICKNESS')
    return (
      <>
        {' '}
        <Chip kind="warn">Sickness</Chip>
      </>
    );
  return null;
}

/** `policyCell(r, page)` (leave.js:64-70). `excuseHref` links the Mark as exception dialog. */
export function PolicyCellView({
  policy,
  excuseHref,
}: {
  policy: PolicyCell;
  excuseHref: string;
}): React.JSX.Element | null {
  if (policy.state === 'NONE') return null;
  if (policy.state === 'FOLLOWED') return <Chip kind="info">Followed policy</Chip>;
  const breaks = policy.breaks.join(' ');

  if (policy.state === 'EXCEPTION')
    return (
      <>
        <Chip kind="info">Exception</Chip>
        <small className="pnote">
          {breaks} {policy.exceptionNote}
        </small>
      </>
    );

  return (
    <>
      <Chip kind="warn">Did not follow</Chip>
      <small className="pnote">{breaks}</small>
      {policy.canExcuse ? (
        <Link className="link pfix" to={excuseHref}>
          Mark as exception
        </Link>
      ) : null}
    </>
  );
}
