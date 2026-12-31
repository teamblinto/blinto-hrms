import { dayLabel, EMPLOYMENT_NAME, fmt, typeLabel } from '@repo/domain';
import type { OwnDays } from '@repo/types';
import { Link, useParams } from 'react-router-dom';

import { useDialog } from '@/app/dialog-url';
import { Avatar } from '@/design/avatar';
import { Breadcrumb } from '@/design/breadcrumb';
import { Button } from '@/design/button';
import { Call } from '@/design/call';
import { Card } from '@/design/card';
import { Chip } from '@/design/chip';
import { Table } from '@/design/table';
import { firstName } from '@/lib/first-name';

import { usePersonBalance } from './api';
import { BalanceChanges } from './leave-balances-page';

/** One person: every category they can use, and the history of changes (`balancePerson`). */
export default function PersonBalancePage(): React.JSX.Element {
  const { userId = '' } = useParams();
  const { href } = useDialog();
  const q = usePersonBalance(userId);
  const d = q.data;

  if (q.isError)
    return (
      <div className="card empty">
        <b>Employee not found</b>
        <p>
          <Link to="/team/balances">Back to balances</Link>
        </p>
      </div>
    );
  if (!d) return <></>;
  const p = d.person;
  const adjust = (t?: string) => href('ladj', { id: p.id, ...(t ? { t } : {}) });
  const own = (x: OwnDays) =>
    x.own ? (
      <>
        {' '}
        <Chip kind="info">{`${x.own > 0 ? '+' : ''}${String(x.own)} for ${firstName(p.fullName)}`}</Chip>
      </>
    ) : null;
  const next = (x: OwnDays) =>
    x.next ? `${dayLabel(x.next.days)} from ${fmt(x.next.startsOn)}` : 'None';
  const action = (type: string, name: string) =>
    d.canAdjust
      ? [
          <Button key="a" cls="sm" href={adjust(type)} aria-label={`Adjust ${name} leave`}>
            Adjust
          </Button>,
        ]
      : [];

  return (
    <>
      <Breadcrumb
        items={[{ label: 'Leave balances', to: '/team/balances' }]}
        current={p.fullName}
      />
      <div className="head">
        <div className="mhead">
          <Avatar person={p} />
          <div>
            <h1>{p.fullName}</h1>
            <p>
              {[p.departmentName, EMPLOYMENT_NAME[p.employmentType].toLowerCase()]
                .filter(Boolean)
                .join(', ')}
            </p>
          </div>
        </div>
        {d.canAdjust ? (
          <div className="right">
            <Button href={href('lassign', { id: p.id })}>Leave categories</Button>
            <Button cls="pri" href={adjust()}>
              Adjust balance
            </Button>
          </div>
        ) : null}
      </div>
      {d.note ? (
        <Call kind="info" className="warncall">
          {d.note}
        </Call>
      ) : null}
      <div className="grid">
        <Card title={`Leave balance, ${String(d.year)}`}>
          <Table
            columns={[
              { label: 'Leave category' },
              { label: 'Allocated' },
              { label: 'Used' },
              { label: 'Booked' },
              { label: 'Remaining' },
              { label: 'Next change' },
              ...(d.canAdjust ? [{ label: 'Action', className: 'num' }] : []),
            ]}
            rows={[
              ...d.balances.map((x) => ({
                key: x.type,
                cells: [
                  <strong key="t">{typeLabel(x.name)}</strong>,
                  <>
                    {dayLabel(x.total)}
                    {own(x)}
                    {x.carried ? (
                      <small className="also">{dayLabel(x.carried)} from last year</small>
                    ) : null}
                  </>,
                  dayLabel(x.used),
                  dayLabel(x.booked),
                  <b key="l">{dayLabel(x.left)}</b>,
                  next(x),
                  ...action(x.type, x.name),
                ],
              })),
              ...d.events.map((x) => ({
                key: x.type,
                cells: [
                  <>
                    <strong>{typeLabel(x.name)}</strong>
                    {x.addedByHr ? <small>Added by HR</small> : null}
                  </>,
                  <>
                    {dayLabel(x.days)} each time
                    {own(x)}
                  </>,
                  dayLabel(x.used),
                  'None',
                  <>
                    <b>{dayLabel(x.days)}</b> each time
                  </>,
                  next(x),
                  ...action(x.type, x.name),
                ],
              })),
            ]}
          />
        </Card>
      </div>
      <div className="grid">
        <Card title="Balance changes">
          <BalanceChanges changes={d.changes} />
        </Card>
      </div>
    </>
  );
}
