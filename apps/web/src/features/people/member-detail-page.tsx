import { dayLabel, fmt, MONTHS, range, typeLabel } from '@repo/domain';
import type { LeaveRequestItem, MemberDetail } from '@repo/types';
import { useState } from 'react';
import { Navigate, useParams } from 'react-router-dom';

import { Avatar } from '@/design/avatar';
import { Breadcrumb } from '@/design/breadcrumb';
import { Button } from '@/design/button';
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
import { InformationCard, OnboardingCard } from '@/features/onboarding';

import { useMember } from './api';
import { LeavingNotice } from './offboarding';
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
  // A former member's record ends on their last day; the newest month says when that was.
  const { data: newest } = useAttendanceMonth(p.id, today.slice(0, 7));
  const until = p.former ? (newest?.end ?? today) : today;
  const bounds = monthSpan(p.joinedOn, until, until.slice(0, 7));
  let key = `${String(pick.y)}-${String(pick.m).padStart(2, '0')}`;
  if (key > bounds.last) key = bounds.last;
  if (key < bounds.first) key = bounds.first;
  const { start, end } = monthSpan(p.joinedOn, until, key);
  const monthName = MONTHS[Number(key.slice(5)) - 1] ?? '';
  const { data: month } = useAttendanceMonth(p.id, key);
  const { data: requests = [] } = useLeaveHistory(p.id);
  const leave = requests
    .filter(
      (r) => r.status !== 'WITHDRAWN' && r.status !== 'DRAFT' && r.from <= end && r.to >= start,
    )
    .sort((a, b) => a.from.localeCompare(b.from));

  const facts: [string, string][] = [
    ...(p.nickname ? ([['Full name', p.legalName]] satisfies [string, string][]) : []),
    ...(p.otherDepartments?.length
      ? ([
          ['Main department', p.departmentName ?? ''],
          ['Also works in', p.otherDepartments.map((d) => d.name).join(', ')],
        ] satisfies [string, string][])
      : ([['Department', p.departmentName ?? '']] satisfies [string, string][])),
    ['Line manager', p.lineManager?.fullName ?? 'None'],
    ['Employment', p.role === 'OWNER' ? 'Owner' : TYPE_LABEL[p.employmentType]],
    ['Employee ID', p.employeeCode],
    ['Access', ACCESS_LABEL[p.role]],
    p.lastWorkingDay ? ['Last working day', fmt(p.lastWorkingDay)] : ['Joined', fmt(p.joinedOn)],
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
      {p.former ? (
        <div className="stack" style={{ gap: 12, marginBottom: 16, justifyItems: 'start' }}>
          <LeavingNotice p={p} />
        </div>
      ) : null}
      {p.role === 'OWNER' || p.former ? null : (
        <div className="mlinks">
          <Button cls="sm" icon="leave" href={`/team/balances/${p.id}`}>
            Leave balance
          </Button>
          <Button cls="sm" icon="clock" href={`/team-attendance/late/${p.id}`}>
            Late record
          </Button>
        </div>
      )}
      <InformationCard userId={p.id} />
      <OnboardingCard member={p} />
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
                <strong key="t">{typeLabel(r.typeName)}</strong>,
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
