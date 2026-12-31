import type { PersonRef, Whereabouts } from '@repo/types';
import { useState } from 'react';

import { Avatar } from '@/design/avatar';
import { Card } from '@/design/card';
import { Segmented } from '@/design/segmented';
import { Table } from '@/design/table';
import {
  DayResultChip,
  inText,
  lateCells,
  outText,
  useTodayStatus,
  useWorkforce,
  useWorkforceClock,
  workedText,
} from '@/features/attendance';

import { type Bucket, bucketTabs, clockKindOf, kindOf, rowsOf, WHERE } from './workforce';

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

/** "Workforce Status" for everyone but HR-family (`colleaguesCard`, home.js): no times. */
export function ColleaguesCard(): React.JSX.Element {
  const [who, setWho] = useState<Bucket>('all');
  const all = useWorkforce().data ?? [];
  const kinds = all.map((r) => kindOf(r.where));
  const gone = kinds.filter((k) => k === 'gone').length;

  return (
    <Card
      title="Workforce Status"
      className="workf"
      right={
        <Segmented
          label="Show employees"
          options={bucketTabs(kinds, 'In Office')}
          value={who}
          onChange={setWho}
        />
      }
    >
      <Table
        cardsOnPhone={false}
        columns={[{ label: 'Employee' }, { label: 'Department' }, { label: 'Status' }]}
        rows={rowsOf(all, (r) => kindOf(r.where), who).map((r) => ({
          key: r.person.id,
          cells: [
            <WhoCell key="p" person={r.person} />,
            r.person.departmentName ?? '',
            <WhereCell key="w" where={r.where} />,
          ],
        }))}
        empty="Nobody here right now"
      />
      {who === 'in' && gone ? (
        <div className="foot">
          {gone === 1 ? '1 person has' : `${String(gone)} people have`} left for the day.
        </div>
      ) : null}
    </Card>
  );
}

/** "Workforce Status" with times and late days, for HR-family (`clockTable`, attendance.js). */
export function ClockTableCard(): React.JSX.Element {
  const [who, setWho] = useState<Bucket>('all');
  const all = useWorkforceClock().data ?? [];
  const limit = useTodayStatus().data?.officeTime.monthlyLateLimit ?? 0;
  const list = rowsOf(all, clockKindOf, who);

  return (
    <Card
      title="Workforce Status"
      className="clockt"
      right={
        <Segmented
          label="Show employees"
          options={bucketTabs(all.map(clockKindOf), 'Clocked In')}
          value={who}
          onChange={setWho}
        />
      }
    >
      <Table
        columns={[
          { label: 'Employee' },
          { label: 'Department' },
          { label: 'Clock in' },
          { label: 'Clock out' },
          { label: 'Worked' },
          { label: 'Status' },
          { label: 'Late this month' },
          { label: 'Action', className: 'num' },
        ]}
        rows={list.map((r) => ({
          key: r.person.id,
          cells: [
            <WhoCell key="p" person={r.person} />,
            r.person.departmentName ?? '',
            inText(r.day),
            outText(r.day),
            { className: 'wk', content: workedText(r.day) || 'None' },
            r.day.clockIn === null ? (
              <WhereCell key="w" where={r.where} />
            ) : (
              <DayResultChip key="w" day={r.day} />
            ),
            ...lateCells(r, limit),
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
