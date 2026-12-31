import { canManage, dayLabel, range, typeLabel } from '@repo/domain';
import type { LeaveRequestItem } from '@repo/types';
import { useState } from 'react';

import { useDialog } from '@/app/dialog-url';
import { Button } from '@/design/button';
import { Card } from '@/design/card';
import { Chip } from '@/design/chip';
import { PageHead } from '@/design/page-head';
import { Pill } from '@/design/pill';
import { Table } from '@/design/table';
import { Who } from '@/design/who';
import { useActor } from '@/features/auth';
import { useToday } from '@/lib/clock';

import { useLeaveQueue } from './api';
import { FilterSelect } from './filters';
import { LeaveCalendar } from './leave-calendar';
import { LeaveTabs } from './leave-tabs';
import { PolicyCellView, ReasonChip, SplitNote, StatusChip } from './parts';
import { whoSub } from './text';

const pending = (r: LeaveRequestItem): boolean =>
  r.status === 'PENDING_MANAGER' || r.status === 'PENDING_FINAL';

/** "Policy checks" cell: open checks while pending, else the policy cell (leave.js:90). */
export function ChecksCell({
  r,
  excuseHref,
}: {
  r: LeaveRequestItem;
  excuseHref: string;
}): React.JSX.Element | null {
  if (!pending(r)) return <PolicyCellView policy={r.policy} excuseHref={excuseHref} />;
  return r.openChecksCount ? (
    <Chip kind="warn">{`${String(r.openChecksCount)} to review`}</Chip>
  ) : (
    <Chip kind="ok">No issues</Chip>
  );
}

/** Team leave requests / Leave management (leave.js:84-92). */
export default function LeaveQueuePage(): React.JSX.Element {
  const actor = useActor();
  const today = useToday();
  const { href } = useDialog();
  const mgr = !canManage(actor);
  const queue = useLeaveQueue().data;
  const [st, setSt] = useState('');
  const [emp, setEmp] = useState('');
  const all = queue?.items ?? [];
  const people = [...new Map(all.map((r) => [r.person.id, r.person])).values()].sort((a, b) =>
    a.fullName.localeCompare(b.fullName),
  );
  const list = all.filter((r) => (!emp || r.person.id === emp) && (!st || r.statusText === st));

  return (
    <>
      <PageHead
        title={mgr ? 'Team leave requests' : 'Leave management'}
        sub={
          mgr
            ? 'Approve or reject requests from your team. HR makes the final decision.'
            : undefined
        }
        right={mgr ? undefined : <LeaveTabs current="" />}
      />
      <div className="pills">
        {(queue?.pills ?? []).map((p) => (
          <Pill key={p.label} label={p.label} value={p.value} />
        ))}
      </div>
      <div className="grid">
        <Card
          title="Team leave requests"
          right={
            <>
              <FilterSelect
                label="All statuses"
                options={queue?.statusOptions ?? []}
                value={st}
                onChange={setSt}
              />
              <FilterSelect
                label="Employee"
                empty="All employees"
                options={people.map((p) => ({ value: p.id, label: p.fullName }))}
                value={emp}
                onChange={setEmp}
              />
            </>
          }
        >
          <Table
            columns={[
              { label: 'Employee' },
              { label: 'Leave type' },
              { label: 'Duration' },
              { label: 'Date' },
              { label: 'Status' },
              { label: 'Policy checks', className: 'wrap' },
              { label: 'Action', className: 'num' },
            ]}
            rows={list.map((r) => {
              const act = r.rank < 1;
              return {
                key: r.id,
                cells: [
                  <Who key="w" person={r.person} sub={whoSub(r)} />,
                  <>
                    {typeLabel(r.typeName)}
                    <ReasonChip r={r} />
                  </>,
                  <>
                    {dayLabel(r.days)}
                    <SplitNote r={r} />
                  </>,
                  range(r),
                  <>
                    <StatusChip status={r.status} text={r.statusText} />
                    {r.status === 'REJECTED' && r.reviewState === 'REQUESTED' ? (
                      <>
                        {' '}
                        <Chip kind="info">Review requested</Chip>
                      </>
                    ) : null}
                  </>,
                  <ChecksCell key="c" r={r} excuseHref={href('excuse', { id: r.id })} />,
                  <Button key="b" cls={act ? 'sm pri' : 'sm'} href={`/team/${r.id}`}>
                    {act ? 'Review' : 'View'}
                  </Button>,
                ],
              };
            })}
            empty="No matching requests"
          />
          <div className="foot">
            Showing {list.length} of {all.length} requests
          </div>
        </Card>
      </div>
      <div className="grid">
        <LeaveCalendar title="Team leave calendar" month={today.slice(0, 7)} />
      </div>
    </>
  );
}
