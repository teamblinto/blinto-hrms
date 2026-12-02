import { clock, hm } from '@repo/domain';
import type { PersonRef, Whereabouts } from '@repo/types';
import { useState } from 'react';
import { Link } from 'react-router-dom';

import { Avatar } from '@/design/avatar';
import { Card } from '@/design/card';
import { Segmented } from '@/design/segmented';
import { Table } from '@/design/table';
import { useWorkforce, useWorkforceClock } from '@/features/attendance';
import { useSession } from '@/features/auth';

import { type Bucket, bucketOf, bucketTabs, clockOrder, colleaguesOrder, WHERE } from './workforce';

const WhoCell = ({ person }: { person: PersonRef }) => (
  <span className="who">
    <Avatar person={person} />
    <strong>{person.fullName}</strong>
  </span>
);

const WhereCell = ({ where }: { where: Whereabouts }) => (
  <span className="where">
    <i className={WHERE[where][1]} />
    {WHERE[where][0]}
  </span>
);

/** "Workforce Status" for everyone but HR-family (home.js:12-17, D7): no times. */
export function ColleaguesCard(): React.JSX.Element {
  const { user } = useSession();
  const [who, setWho] = useState<Bucket>('');
  const all = colleaguesOrder(useWorkforce().data ?? [], user.departmentId);
  const list = all.filter((r) => !who || bucketOf(r.where) === who);

  return (
    <Card
      title="Workforce Status"
      className="workf"
      right={
        <Segmented
          label="Show colleagues"
          options={bucketTabs(all)}
          value={who}
          onChange={setWho}
        />
      }
    >
      <Table
        cardsOnPhone={false}
        columns={[{ label: 'Employee' }, { label: 'Department' }, { label: 'Status' }]}
        rows={list.map((r) => ({
          key: r.person.id,
          cells: [
            <WhoCell key="p" person={r.person} />,
            r.person.departmentName ?? '',
            <WhereCell key="w" where={r.where} />,
          ],
        }))}
        empty="Nobody here right now"
      />
    </Card>
  );
}

/** "Workforce clock in today" for HR, Admin and Owner (attendance.js:120-126). */
export function ClockTableCard(): React.JSX.Element {
  const [who, setWho] = useState<Bucket>('');
  const all = clockOrder(useWorkforceClock().data ?? []);
  const list = all.filter((r) => !who || bucketOf(r.where) === who);

  return (
    <Card
      title="Workforce clock in today"
      className="clockt"
      right={
        <>
          <Segmented
            label="Show employees"
            options={bucketTabs(all)}
            value={who}
            onChange={setWho}
          />
          <Link className="link" to="/team-attendance">
            Open team attendance
          </Link>
        </>
      }
    >
      <Table
        columns={[
          { label: 'Employee' },
          { label: 'Department' },
          { label: 'Clock in' },
          { label: 'Clock out' },
          { label: 'Worked', className: 'num' },
          { label: 'Status' },
        ]}
        rows={list.map(({ person, where, day }) => ({
          key: person.id,
          cells: [
            <WhoCell key="p" person={person} />,
            person.departmentName ?? '',
            day.clockIn === null ? 'None' : clock(day.clockIn),
            day.live ? 'Working' : day.clockOut === null ? 'None' : clock(day.clockOut),
            day.workedMinutes === null ? '' : hm(day.workedMinutes) + (day.live ? ' so far' : ''),
            <WhereCell key="w" where={where} />,
          ],
        }))}
        empty="Nobody here right now"
      />
      <div className="foot">
        Showing {list.length} of {all.length} employees
      </div>
    </Card>
  );
}
