import { clock, dayLabel, fmt, isWarningOpen, wd } from '@repo/domain';
import type { AttendanceWarning } from '@repo/types';
import { useParams } from 'react-router-dom';

import { useDialog } from '@/app/dialog-url';
import { Avatar } from '@/design/avatar';
import { Breadcrumb } from '@/design/breadcrumb';
import { Button } from '@/design/button';
import { Card } from '@/design/card';
import { Kpi } from '@/design/kpi';
import { Table } from '@/design/table';
import { useToday } from '@/lib/clock';

import { useLateRecord } from './api';
import { DayResultChip } from './parts';
import { monthName, WarningChip, WarningSteps, WarningTalk } from './warning-parts';

const crumbs = [{ label: 'Late arrivals', to: '/team-attendance/late' }];

function WarningCard({ w }: { w: AttendanceWarning }): React.JSX.Element {
  const { href } = useDialog();

  return (
    <div className="grid">
      <Card title={`Warning, ${monthName(w.month)}`} right={<WarningChip w={w} />}>
        <div className="body wbody">
          <WarningSteps w={w} />
          <WarningTalk w={w} />
          {isWarningOpen(w.status) && w.canDecide ? (
            <div className="actions-row">
              <Button href={href('warn', { id: `${w.id}|no` })}>Withdraw</Button>
              <Button cls="danger" href={href('warn', { id: `${w.id}|yes` })}>
                Confirm warning
              </Button>
            </div>
          ) : null}
          {w.status === 'ISSUED' ? (
            <p className="small">
              {w.person.fullName} has this on their dashboard and in their Inbox. HR gets a message
              when they respond.
            </p>
          ) : null}
        </div>
      </Card>
    </div>
  );
}

/** One person: late days this year and the steps of each warning (`lateRecord`, late.js). */
export default function LateRecordPage(): React.JSX.Element {
  const { userId = '' } = useParams();
  const { href } = useDialog();
  const year = useToday().slice(0, 4);
  const q = useLateRecord(userId);
  const r = q.data;

  if (q.isError)
    return (
      <>
        <Breadcrumb items={crumbs} current="Not found" />
        <div className="card empty">
          <b>Employee not found</b>
        </div>
      </>
    );
  if (!r) return <></>;
  const p = r.person;

  return (
    <>
      <Breadcrumb items={crumbs} current={p.fullName} />
      <div className="head">
        <div className="mhead">
          <Avatar person={p} />
          <div>
            <h1>{p.fullName}</h1>
            <p>{[p.jobTitle, p.departmentName].filter(Boolean).join(', ')}</p>
          </div>
        </div>
        {r.canWarn ? (
          <div className="right">
            <Button cls="pri" href={href('warnnew', { id: p.id })}>
              Issue warning
            </Button>
          </div>
        ) : null}
      </div>
      <div className="kpis">
        <Kpi
          label="Late this month"
          value={dayLabel(r.lateThisMonth)}
          note={`${String(r.limit)} allowed`}
        />
        <Kpi label="Late this year" value={dayLabel(r.lateThisYear)} />
        <Kpi
          label="Warnings this year"
          value={
            r.warnings.filter((w) => w.month.startsWith(year) && w.status !== 'WITHDRAWN').length
          }
        />
        <Kpi label="Line manager" value={r.managerName ?? 'None'} />
      </div>
      {r.warnings.map((w) => (
        <WarningCard key={w.id} w={w} />
      ))}
      <div className="grid">
        <Card title="Late days this year">
          <Table
            columns={[
              { label: 'Day' },
              { label: 'Clock in' },
              { label: 'Late by' },
              { label: 'Result' },
              { label: 'Step' },
            ]}
            rows={r.days.map(({ day, lateBy }) => ({
              key: day.date,
              cells: [
                <strong key="d">{wd(day.date)}</strong>,
                day.clockIn === null ? 'None' : clock(day.clockIn),
                `${String(lateBy)} min`,
                <DayResultChip key="r" day={day} />,
                <>
                  Late #{day.lateNo} in {fmt(day.date, { month: 'long' })}
                  <small className="also">{day.lateStep}</small>
                </>,
              ],
            }))}
            empty="No late days this year"
          />
        </Card>
      </div>
    </>
  );
}
