import { statusChipKind, typeLabel } from '@repo/domain';
import type { BalanceRow, LeaveRequestItem, LeaveStatus, PolicyCell } from '@repo/types';
import { Link } from 'react-router-dom';

import { Chip } from '@/design/chip';
import { FileLink } from '@/design/file-viewer';
import { Icon } from '@/design/icons';
import { tip } from '@/design/tip';

const dd = (n: number): string => `${String(n)} ${n === 1 ? 'day' : 'days'}`;
const pct = (n: number, t: number): number => Math.max(0, (n / (t || 1)) * 100);

/** `balanceRows(b)` (leave.js:16-19): one bar per balance type. */
export function BalanceRows({ rows }: { rows: readonly BalanceRow[] }): React.JSX.Element {
  return (
    <>
      {rows.map((x) => {
        const name = typeLabel(x.name);
        const short = x.name;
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

/** `splitNote(r)` (ui.js): "Paid from 1 sick + 2 casual, 1 without pay". */
export const SplitNote = ({ r }: { r: Pick<LeaveRequestItem, 'splitText'> }) =>
  r.splitText ? <small className="lsplit">{r.splitText}</small> : null;

/** `statusChip(r)` (leave.js:14). */
export const StatusChip = ({
  status,
  text,
}: {
  status: LeaveStatus;
  text: string;
}): React.JSX.Element => <Chip kind={statusChipKind(status)}>{text}</Chip>;

/** `sickTag(r, block)` (ui.js:79): other leave taken because the person was sick. */
export function SickTag({
  r,
  inline = false,
}: {
  r: Pick<LeaveRequestItem, 'type' | 'urgency'>;
  inline?: boolean;
}): React.JSX.Element | null {
  if (r.urgency !== 'SICKNESS' || r.type === 'SICK') return null;
  const c = <Chip kind="warn">Taken as sick leave</Chip>;
  return inline ? <> {c}</> : <span className="stag">{c}</span>;
}

/** `reasonChip(r)` (ui.js:80): Emergency, or the sick tag, after the type. */
export function ReasonChip({
  r,
}: {
  r: Pick<LeaveRequestItem, 'type' | 'urgency'>;
}): React.JSX.Element | null {
  if (r.urgency === 'EMERGENCY')
    return (
      <>
        {' '}
        <Chip kind="bad">Emergency</Chip>
      </>
    );
  return <SickTag r={r} inline />;
}

/** Info button after the policy chip (leave.js:64): hover or tap shows why. */
const PolicyInfo = ({ why }: { why: string }): React.JSX.Element => (
  <button
    type="button"
    className="pinfo"
    aria-label={`Why: ${why}`}
    {...tip('Why it did not follow policy', why)}
  >
    <Icon name="info" size={16} />
  </button>
);

/** `policyCell(r, page)` (leave.js:66-71). `excuseHref` links the Mark as exception dialog. */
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
        <span className="pchip">
          <Chip kind="info">Exception</Chip>
          <PolicyInfo why={breaks} />
        </span>
        <small className="pnote">
          {policy.exceptionNote}
          {policy.exceptionEvidence ? (
            <>
              {' '}
              <FileLink file={policy.exceptionEvidence} />
            </>
          ) : null}
        </small>
      </>
    );

  return (
    <>
      <span className="pchip">
        <Chip kind="warn">Did not follow</Chip>
        <PolicyInfo why={breaks} />
      </span>
      {policy.canExcuse ? (
        <Link className="link pfix" to={excuseHref}>
          Mark as exception
        </Link>
      ) : null}
    </>
  );
}
