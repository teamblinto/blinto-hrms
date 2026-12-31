import { dayLabel, isWarningOpen, wd, fmt } from '@repo/domain';
import type { AttendanceWarning } from '@repo/types';
import { useState } from 'react';
import { Link } from 'react-router-dom';

import { Button } from '@/design/button';
import { Card } from '@/design/card';
import { Chip } from '@/design/chip';
import { Kpi } from '@/design/kpi';
import { Select } from '@/design/select';
import { Table } from '@/design/table';
import { useToday } from '@/lib/clock';
import { departmentNames, worksIn } from '@/lib/departments';

import { useLateOverview } from './api';
import { LateActionButton, PersonCell, SearchEmployees } from './parts';
import { TeamHead } from './team-head';
import { monthName, WarningChip } from './warning-parts';

const recordOf = (userId: string): string => `/team-attendance/late/${userId}`;

const SPLIT = [
  ['ISSUED', 'waiting for the employee'],
  ['EXPLAINED', 'waiting for HR'],
  ['CONFIRMED', 'confirmed'],
  ['WITHDRAWN', 'withdrawn'],
] as const;

/** "Warning history": warnings are counted in the month HR sent them. */
function History({ all }: { all: readonly AttendanceWarning[] }): React.JSX.Element {
  const today = useToday();
  const [month, setMonth] = useState(today.slice(0, 7));
  const sentOn = (w: AttendanceWarning) => w.events[0]?.on ?? '';
  const sent = all.filter((w) => !month || sentOn(w).startsWith(month));
  const months = Array.from(
    { length: Number(today.slice(5, 7)) },
    (_, i) => `${today.slice(0, 4)}-${String(i + 1).padStart(2, '0')}`,
  ).reverse();
  const split = SPLIT.map(([status, text]) => [
    sent.filter((w) => w.status === status).length,
    text,
  ])
    .filter(([n]) => n)
    .map(([n, text]) => `${String(n)} ${String(text)}`)
    .join(', ');

  return (
    <Card
      title="Warning history"
      className="warnh"
      right={
        <Select
          filter
          label="Sent in"
          options={[
            ...months.map((m) => ({ value: m, label: monthName(m) })),
            { value: '', label: 'All months' },
          ]}
          value={month}
          onChange={setMonth}
        />
      }
    >
      <Table
        columns={[
          { label: 'Employee' },
          { label: 'Late month' },
          { label: 'Late days' },
          { label: 'Sent by' },
          { label: 'Status' },
          { label: 'Action', className: 'num' },
        ]}
        rows={sent.map((w) => ({
          key: w.id,
          cells: [
            <PersonCell key="p" person={w.person} />,
            monthName(w.month),
            w.lateDays,
            <>
              {w.events[0]?.byName}
              <small className="also">{sentOn(w) ? fmt(sentOn(w)) : ''}</small>
            </>,
            <WarningChip key="c" w={w} />,
            <Button
              key="v"
              cls="sm"
              href={recordOf(w.person.id)}
              aria-label={`View the warning of ${w.person.fullName}`}
            >
              View
            </Button>,
          ],
        }))}
        empty={month ? `No warnings sent in ${monthName(month)}` : 'No warnings yet'}
      />
      {sent.length ? (
        <div className="foot">
          {sent.length} {sent.length === 1 ? 'warning' : 'warnings'} sent
          {month ? ` in ${monthName(month)}` : ''}: {split}.
        </div>
      ) : null}
    </Card>
  );
}

/** Team attendance → Late arrivals (`lateTab`, late.js). */
export default function LatePage(): React.JSX.Element {
  const today = useToday();
  const { data } = useLateOverview();
  const [q, setQ] = useState('');
  const [dept, setDept] = useState('');
  const [show, setShow] = useState('');
  if (!data) return <TeamHead tab="late" />;
  const { rows, limit, warnFrom, warnings } = data;
  const list = rows.filter(
    (x) =>
      (!q ||
        `${x.person.fullName} ${x.person.jobTitle ?? ''}`
          .toLowerCase()
          .includes(q.toLowerCase())) &&
      worksIn(x.person, dept) &&
      (!show || (show === 'over' ? x.lateThisMonth > limit : x.warningOpen || x.warningDue)),
  );
  const departments = departmentNames(rows.map((x) => x.person));
  const thisMonth = warnings.filter((w) => w.events[0]?.on.startsWith(today.slice(0, 7)));

  return (
    <>
      <TeamHead tab="late" />
      <div className="kpis">
        <Kpi label="Late days this month" value={rows.reduce((n, x) => n + x.lateThisMonth, 0)} />
        <Kpi
          label="Past the allowance"
          value={rows.filter((x) => x.lateThisMonth > limit).length}
          note={`More than ${String(limit)} late days`}
        />
        <Kpi
          label="Warnings due"
          value={rows.filter((x) => x.warningDue).length}
          note={`From ${String(warnFrom)} late days`}
        />
        <Kpi
          label="Warnings sent this month"
          value={thisMonth.length}
          note={`${String(warnings.filter((w) => isWarningOpen(w.status)).length)} in progress`}
        />
      </div>
      <div className="grid">
        <Card
          title="Late days by employee"
          className="latet"
          right={
            <>
              <SearchEmployees value={q} onChange={setQ} />
              <Select
                filter
                label="Department"
                placeholder="All departments"
                options={departments}
                value={dept}
                onChange={setDept}
              />
              <Select
                filter
                label="Show"
                placeholder="Everyone"
                options={[
                  { value: 'over', label: 'Past the allowance' },
                  { value: 'warn', label: 'Needs a warning step' },
                ]}
                value={show}
                onChange={setShow}
              />
            </>
          }
        >
          <Table
            columns={[
              { label: 'Employee' },
              { label: 'Department' },
              { label: 'This month' },
              { label: 'This year' },
              { label: 'Last late day' },
              { label: 'Current step' },
              { label: 'Action', className: 'num' },
            ]}
            rows={list.map((x) => ({
              key: x.person.id,
              href: recordOf(x.person.id),
              className: 'rowlink',
              cells: [
                <Link
                  key="p"
                  className="wlink"
                  to={recordOf(x.person.id)}
                  aria-label={`Late record of ${x.person.fullName}`}
                >
                  <PersonCell person={x.person} />
                </Link>,
                x.person.departmentName ?? '',
                <span key="m">
                  <b className={x.lateThisMonth > limit ? 'over' : ''}>{x.lateThisMonth}</b> of{' '}
                  {limit} allowed
                </span>,
                dayLabel(x.lateThisYear),
                x.lastLateDay ? wd(x.lastLateDay) : 'None',
                <Chip key="s" kind={x.step.kind}>
                  {x.step.text}
                </Chip>,
                <LateActionButton key="a" person={x.person} action={x.lateAction ?? 'VIEW'} />,
              ],
            }))}
            empty="No matching employees"
          />
          <div className="foot">
            Showing {list.length} of {rows.length} employees. {limit} late days a month are allowed.
            Then a reminder, a coaching notice, and a formal warning from {warnFrom}.
          </div>
        </Card>
      </div>
      <div className="grid">
        <History all={warnings} />
      </div>
    </>
  );
}
