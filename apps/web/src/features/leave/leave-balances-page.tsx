import { dayLabel, fmt, typeLabel } from '@repo/domain';
import type { BalanceChange, EmployeeBalance, LeaveCategory } from '@repo/types';
import { useState } from 'react';
import { Link } from 'react-router-dom';

import { useDialog } from '@/app/dialog-url';
import { Button } from '@/design/button';
import { Card } from '@/design/card';
import { Chip } from '@/design/chip';
import { useConfirm } from '@/design/confirm-context';
import { PageHead } from '@/design/page-head';
import { Table } from '@/design/table';
import { useToast } from '@/design/toast-context';
import { Who } from '@/design/who';
import { errorText } from '@/lib/api-client';
import { departmentNames, worksIn } from '@/lib/departments';

import { useLeaveBalances, useRemoveAdjustment } from './api';
import { FilterSelect, SearchBox } from './filters';
import { LeaveTabs } from './leave-tabs';

const linkOf = (userId: string): string => `/team/balances/${userId}`;

/** "Balance changes" (`adjTable`, entitle.js); `names` adds the employee column. */
export function BalanceChanges({
  changes,
  names = false,
}: {
  changes: readonly BalanceChange[];
  names?: boolean;
}): React.JSX.Element {
  const confirm = useConfirm();
  const toast = useToast();
  const remove = useRemoveAdjustment();
  const onRemove = async (x: BalanceChange) => {
    const yes = await confirm({
      title: 'Remove this change?',
      text: `${x.person.fullName} keeps ${dayLabel(x.before)} of ${typeLabel(x.name).toLowerCase()}. The change stays in the history as removed.`,
      yes: 'Remove change',
    });
    if (!yes) return;
    try {
      await remove.mutateAsync(x.id);
      toast('Scheduled change removed');
    } catch (cause) {
      toast(errorText(cause));
    }
  };

  return (
    <Table
      columns={[
        ...(names ? [{ label: 'Employee' }] : []),
        { label: 'Leave category' },
        { label: 'Before' },
        { label: 'After' },
        { label: 'Starts' },
        { label: 'Reason', className: 'wrap' },
        { label: 'Changed by' },
        { label: 'Status' },
      ]}
      rows={changes.map((x) => ({
        key: x.id,
        cells: [
          ...(names
            ? [
                <Link key="w" className="wlink" to={linkOf(x.person.id)}>
                  <Who person={x.person} sub={x.person.jobTitle ?? ''} />
                </Link>,
              ]
            : []),
          typeLabel(x.name),
          dayLabel(x.before),
          <b key="a">{dayLabel(x.after)}</b>,
          fmt(x.startsOn),
          x.reason,
          <>
            {x.changedByName}
            <small className="also">{fmt(x.changedOn)}</small>
          </>,
          <>
            {x.state === 'REMOVED' ? (
              <Chip kind="neutral">Removed</Chip>
            ) : x.state === 'SCHEDULED' ? (
              <Chip kind="info">Scheduled</Chip>
            ) : (
              <Chip kind="ok">In effect</Chip>
            )}
            {x.canRemove ? (
              <button type="button" className="link adjdel" onClick={() => void onRemove(x)}>
                Remove
              </button>
            ) : null}
          </>,
        ],
      }))}
      empty="No balance changes yet"
    />
  );
}

const has = (e: EmployeeBalance, c: LeaveCategory): boolean =>
  e.balances.some((b) => b.type === c.code) || e.events.some((x) => x.type === c.code);

/** Leave management → Balances (`balancesPage`, entitle.js). */
export default function LeaveBalancesPage(): React.JSX.Element {
  const data = useLeaveBalances().data;
  const { href } = useDialog();
  const [q, setQ] = useState('');
  const [dept, setDept] = useState('');
  const [type, setType] = useState('');
  const all = data?.people ?? [];
  const categories = data?.categories ?? [];
  const yearly = categories.filter((c) => c.per === 'YEAR');
  const only = categories.find((c) => c.code === type);
  const list = all.filter(
    (e) =>
      (!q ||
        `${e.person.fullName} ${e.person.jobTitle ?? ''}`
          .toLowerCase()
          .includes(q.toLowerCase())) &&
      worksIn(e.person, dept) &&
      (!only || has(e, only)),
  );
  const departments = departmentNames(all.map((e) => e.person));
  const employee = (e: EmployeeBalance) => [
    <Link
      key="w"
      className="wlink"
      to={linkOf(e.person.id)}
      aria-label={`Leave balance of ${e.person.fullName}`}
    >
      <Who person={e.person} sub={e.person.jobTitle ?? ''} />
    </Link>,
    e.person.departmentName ?? '',
  ];
  const action = (e: EmployeeBalance, t?: string) =>
    e.canAdjust ? (
      <Button
        key="a"
        cls="sm"
        href={href('ladj', { id: e.person.id, ...(t ? { t } : {}) })}
        aria-label={`Adjust leave for ${e.person.fullName}`}
      >
        Adjust
      </Button>
    ) : (
      <Button key="a" cls="sm" href={linkOf(e.person.id)}>
        View
      </Button>
    );
  const base = [{ label: 'Employee' }, { label: 'Department' }];
  const last = { label: 'Action', className: 'num' };

  return (
    <>
      <PageHead title="Leave management" right={<LeaveTabs current="balances" />} />
      <div className="grid">
        <Card
          title="Employee leave balances"
          className="balt"
          right={
            <>
              <SearchBox placeholder="Search employees" value={q} onChange={setQ} />
              <FilterSelect
                label="Department"
                empty="All departments"
                options={departments}
                value={dept}
                onChange={setDept}
              />
              <FilterSelect
                label="Leave category"
                empty="All yearly leave"
                options={categories.map((c) => ({ value: c.code, label: typeLabel(c.name) }))}
                value={type}
                onChange={setType}
              />
            </>
          }
        >
          {only ? (
            <Table
              columns={[
                ...base,
                { label: 'Leave category' },
                { label: 'Allocated' },
                { label: 'Used' },
                ...(only.per === 'YEAR' ? [{ label: 'Booked' }] : []),
                { label: 'Remaining' },
                last,
              ]}
              rows={list.map((e) => {
                const b = e.balances.find((x) => x.type === only.code);
                const ev = e.events.find((x) => x.type === only.code);
                return {
                  key: e.person.id,
                  href: linkOf(e.person.id),
                  className: 'rowlink',
                  cells: [
                    ...employee(e),
                    typeLabel(only.name),
                    ev ? `${dayLabel(ev.days)} each time` : dayLabel(b?.total ?? 0),
                    dayLabel(ev?.used ?? b?.used ?? 0),
                    ...(only.per === 'YEAR' ? [dayLabel(b?.booked ?? 0)] : []),
                    <b key="r">{ev ? `${dayLabel(ev.days)} each time` : dayLabel(b?.left ?? 0)}</b>,
                    action(e, only.code),
                  ],
                };
              })}
              empty="No matching employees"
            />
          ) : (
            <Table
              columns={[...base, ...yearly.map((c) => ({ label: typeLabel(c.name) })), last]}
              rows={list.map((e) => ({
                key: e.person.id,
                href: linkOf(e.person.id),
                className: 'rowlink',
                cells: [
                  ...employee(e),
                  ...yearly.map((c) => {
                    const x = e.balances.find((b) => b.type === c.code);
                    return x ? (
                      <span className="balc" key={c.code}>
                        <b>{x.left}</b> left
                        <small>
                          {x.used + x.booked} used of {x.total}
                        </small>
                      </span>
                    ) : (
                      <small key={c.code}>Not eligible yet</small>
                    );
                  }),
                  action(e),
                ],
              }))}
              empty="No matching employees"
            />
          )}
          <div className="foot">
            Showing {list.length} of {all.length} employees. Balances are for {data?.year}.
          </div>
        </Card>
      </div>
      <div className="grid">
        <Card title="Balance changes">
          <BalanceChanges changes={data?.changes ?? []} names />
        </Card>
      </div>
    </>
  );
}
