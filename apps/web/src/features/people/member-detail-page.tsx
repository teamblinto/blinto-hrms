import { dayLabel, fmt, MONTHS, range, typeLabel } from '@repo/domain';
import type { LeaveRequestItem, MemberDetail } from '@repo/types';
import { useState } from 'react';
import { Navigate, useParams } from 'react-router-dom';

import { Avatar } from '@/design/avatar';
import { Breadcrumb } from '@/design/breadcrumb';
import { Card } from '@/design/card';
import { Chip } from '@/design/chip';
import { Table } from '@/design/table';
import {
  AttendanceHistoryCard,
  MonthOverview,
  MonthPicks,
  useAttendanceMonth,
} from '@/features/attendance';
import { useToday } from '@/lib/clock';

import { useLeaveHistory } from '@/features/leave';

import { useMember } from './api';
import { ACCESS_LABEL, monthSpan, TYPE_LABEL } from './people-text';

const PENDING = new Set(['PENDING_MANAGER', 'PENDING_FINAL']);

/** One team member's month (people.js:33-44). */
export default function MemberDetailPage(): React.JSX.Element | null {
  const { id = '' } = useParams();
  const member = useMember(id);

  if (member.isPending) return null;
  if (!member.data) return <Navigate to="/workforce" replace />;

  return <Detail p={member.data} />;
}

function Detail({ p }: { p: MemberDetail }): React.JSX.Element {
  const today = useToday();
  const [pick, setPick] = useState({ y: Number(today.slice(0, 4)), m: Number(today.slice(5, 7)) });
  const bounds = monthSpan(p.joinedOn, today, today.slice(0, 7));
  let key = `${String(pick.y)}-${String(pick.m).padStart(2, '0')}`;
  if (key > bounds.last) key = `${String(pick.y)}-${bounds.last.slice(5)}`;
  if (key < bounds.first) key = `${String(pick.y)}-${bounds.first.slice(5)}`;
  const { start, end } = monthSpan(p.joinedOn, today, key);
  const monthName = MONTHS[Number(key.slice(5)) - 1] ?? '';
  const { data: month } = useAttendanceMonth(p.id, key);
  const { data: requests = [] } = useLeaveHistory(p.id);
  const leave = requests
    .filter(
      (r) => r.status !== 'WITHDRAWN' && r.status !== 'DRAFT' && r.from <= end && r.to >= start,
    )
    .sort((a, b) => a.from.localeCompare(b.from));

  const facts: [string, string][] = [
    ['Department', p.departmentName ?? ''],
    ['Line manager', p.lineManager?.fullName ?? 'None'],
    ['Employment', p.role === 'OWNER' ? 'Owner' : TYPE_LABEL[p.employmentType]],
    ['Employee ID', p.employeeCode],
    ['Access', ACCESS_LABEL[p.role]],
    ['Joined', fmt(p.joinedOn)],
  ];

  return (
    <>
      <Breadcrumb items={[{ label: 'Team members', to: '/workforce' }]} current={p.fullName} />
      <div className="head">
        <div className="mhead">
          <Avatar person={p} />
          <div>
            <h1>{p.fullName}</h1>
            <p>{p.jobTitle}</p>
          </div>
        </div>
        <div className="right">
          <MonthPicks
            range={{ firstMonth: bounds.first, lastMonth: bounds.last }}
            value={key}
            onChange={setPick}
          />
        </div>
      </div>
      <dl className="mfacts">
        {facts.map(([dt, dd]) => (
          <div key={dt}>
            <dt>{dt}</dt>
            <dd>{dd}</dd>
          </div>
        ))}
      </dl>
      {month ? <MonthOverview data={month} /> : null}
      <div className="grid">
        <Card title={`Leave in ${monthName}`}>
          <Table
            columns={[
              { label: 'Leave type' },
              { label: 'Date' },
              { label: 'Duration' },
              { label: 'Status' },
            ]}
            rows={leave.map((r: LeaveRequestItem) => ({
              key: r.id,
              cells: [
                <strong key="t">{typeLabel(r.type)}</strong>,
                range(r),
                dayLabel(r.days),
                <Chip key="s" kind={PENDING.has(r.status) ? 'warn' : undefined}>
                  {r.statusText}
                </Chip>,
              ],
            }))}
            empty="No leave this month"
          />
        </Card>
      </div>
      {month ? (
        <div className="grid">
          <AttendanceHistoryCard data={month} bare />
        </div>
      ) : null}
    </>
  );
}
