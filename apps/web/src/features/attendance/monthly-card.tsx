import { MONTHS } from '@repo/domain';
import type { PersonRef } from '@repo/types';
import { useState } from 'react';

import { Button } from '@/design/button';
import { Card } from '@/design/card';
import { Select } from '@/design/select';
import { Table } from '@/design/table';
import { useReports } from '@/features/people';
import { departmentNames, worksIn } from '@/lib/departments';

import { useAttendanceMonth, useMonthlyAttendance } from './api';
import { clampMonth, monthKey } from './format';
import { AttendanceHistoryCard } from './history-card';
import { MonthPicks, PersonCell, SearchEmployees } from './parts';

type Pick = { y: number; m: number } | null;

function DepartmentPick({
  people,
  value,
  onChange,
}: {
  people: readonly PersonRef[];
  value: string;
  onChange: (v: string) => void;
}): React.JSX.Element {
  const names = departmentNames(people);

  return (
    <Select
      filter
      label="Department"
      placeholder="All departments"
      options={names}
      value={value}
      onChange={onChange}
    />
  );
}

/** Monthly attendance: everyone, or one person's days (`monthlyCard`, late.js). */
export function MonthlyCard({ manage }: { manage: boolean }): React.JSX.Element | null {
  const team = useReports().data ?? [];
  const [dept, setDept] = useState('');
  const [emp, setEmp] = useState('');
  const [q, setQ] = useState('');
  const [pick, setPick] = useState<Pick>(null);
  const month = pick ? monthKey(pick.y, pick.m) : '';
  const all = useMonthlyAttendance(month).data;
  const person = useAttendanceMonth(emp, month, emp !== '').data;
  const inDept = team.filter((p) => worksIn(p, dept));
  const chooseDept = (d: string) => {
    setDept(d);
    setEmp('');
  };

  if (emp)
    return person?.person.id === emp ? (
      <AttendanceHistoryCard
        data={person}
        onMonthChange={setPick}
        extra={
          <>
            {manage ? <DepartmentPick people={team} value={dept} onChange={chooseDept} /> : null}
            <Select
              filter
              label="Employee"
              placeholder="All employees"
              options={inDept.map((p) => ({ value: p.id, label: p.fullName }))}
              value={emp}
              onChange={setEmp}
            />
          </>
        }
      />
    ) : null;
  if (!all) return null;
  const shown = clampMonth(pick, all);
  const list = all.rows.filter(
    ({ person: p }) =>
      worksIn(p, dept) &&
      `${p.fullName} ${p.jobTitle ?? ''} ${p.employeeCode}`.toLowerCase().includes(q.toLowerCase()),
  );
  const count = (n: number, over = false) =>
    n ? <b className={over ? 'over' : undefined}>{n}</b> : '0';

  return (
    <Card
      title={
        <>
          Monthly attendance
          <small className="h2sub">
            {MONTHS[Number(shown.slice(5)) - 1]} {shown.slice(0, 4)}
          </small>
        </>
      }
      className="montht"
      right={
        <>
          <SearchEmployees label="Search monthly attendance" value={q} onChange={setQ} />
          {manage ? <DepartmentPick people={team} value={dept} onChange={chooseDept} /> : null}
          <MonthPicks range={all} value={shown} onChange={setPick} />
        </>
      }
    >
      <Table
        columns={[
          { label: 'Employee' },
          { label: 'Department' },
          { label: 'On time' },
          { label: 'Grace time' },
          { label: 'Late' },
          { label: 'No clock in' },
          { label: 'On leave' },
          { label: 'Action', className: 'num' },
        ]}
        rows={list.map(({ person: p, counts: c }) => ({
          key: p.id,
          className: 'rowlink',
          onOpen: () => {
            setEmp(p.id);
          },
          cells: [
            <PersonCell key="p" person={p} />,
            p.departmentName ?? '',
            ...(c
              ? [
                  count(c.onTime),
                  count(c.grace),
                  count(c.late, c.late > all.lateLimit),
                  count(c.noClockIn),
                  count(c.onLeave),
                ]
              : ['Not employed yet', '', '', '', '']),
            <Button
              key="a"
              cls="sm"
              aria-label={`Daily record of ${p.fullName}`}
              onClick={() => {
                setEmp(p.id);
              }}
            >
              View days
            </Button>,
          ],
        }))}
        empty="No matching employees"
      />
      <div className="foot">
        Showing {list.length} of {all.rows.length} employees
      </div>
    </Card>
  );
}
