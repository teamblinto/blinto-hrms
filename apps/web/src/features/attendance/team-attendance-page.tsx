import { canManage, clock, fmt, followUpFooter, wd } from '@repo/domain';
import type { CorrectionRow, IsoDate, PersonRef, RosterResponse } from '@repo/types';
import { useState } from 'react';

import { useDialog } from '@/app/dialog-url';
import { Button } from '@/design/button';
import { Card } from '@/design/card';
import { Chip } from '@/design/chip';
import { Icon } from '@/design/icons';
import { Kpi } from '@/design/kpi';
import { Select } from '@/design/select';
import { Table } from '@/design/table';
import { useActor } from '@/features/auth';
import { useDepartments, useReports } from '@/features/people';
import { useToday } from '@/lib/clock';

import {
  useAttendanceMonth,
  useCorrections,
  useLateFollowUps,
  useOfficeTime,
  useRoster,
} from './api';
import { AttendanceHistoryCard } from './history-card';
import { inText, monthKey, outText, workedText } from './format';
import { DayResultChip, PersonCell } from './parts';
import { TeamHead } from './team-head';

const span = (inAt: number | null, out: number | null, none: string) =>
  `${inAt === null ? 'None' : clock(inAt)} to ${out === null ? none : clock(out)}`;

/** Correction requests card for canManage (attendance.js:105, 110). */
function CorrectionsCard(): React.JSX.Element {
  const { data = [] } = useCorrections();
  const dialog = useDialog();
  const row = (c: CorrectionRow) => ({
    key: c.id,
    cells: [
      <PersonCell key="p" person={c.person} />,
      wd(c.date),
      span(c.recordedIn, c.recordedOut, 'none'),
      <>
        <b>{c.kind === 'EXCEPTION' ? 'Exception' : span(c.requestedIn, c.requestedOut, 'now')}</b>
        {c.kind === 'EXCEPTION' && c.evidence ? (
          <small className="pnote">{c.evidence.name}</small>
        ) : null}
      </>,
      { content: c.reason, className: 'wrap' },
      {
        className: 'num',
        content: !c.canReview ? (
          <Chip kind="warn">{`Waiting for ${c.reviewerLabel}`}</Chip>
        ) : (
          <span className="pair">
            <Button cls="sm" href={dialog.href('fixno', { id: c.id })}>
              Reject
            </Button>
            <Button cls="sm pri" href={dialog.href('fixyes', { id: c.id })}>
              Approve
            </Button>
          </span>
        ),
      },
    ],
  });

  return (
    <div className="grid">
      <Card title="Correction requests">
        <Table
          columns={[
            { label: 'Employee' },
            { label: 'Day' },
            { label: 'Recorded' },
            { label: 'Requested' },
            { label: 'Reason' },
            { label: 'Action', hidden: true },
          ]}
          rows={data.map(row)}
          empty="No corrections waiting"
        />
      </Card>
    </div>
  );
}

/** Late arrival follow-ups (attendance.js:72-75). */
function FollowUpsCard({ limit }: { limit: number }): React.JSX.Element {
  const { data = [] } = useLateFollowUps();

  return (
    <div className="grid">
      <Card title="Late arrival follow-ups">
        <Table
          columns={[
            { label: 'Employee' },
            { label: 'Late this month', className: 'num' },
            { label: 'Current step' },
          ]}
          rows={data.map((f) => ({
            key: f.person.id,
            cells: [
              <PersonCell key="p" person={f.person} />,
              f.lateCount,
              <Chip key="s" kind={f.severe ? 'bad' : 'warn'}>
                {f.step}
              </Chip>,
            ],
          }))}
          empty="Nobody is past the late allowance this month"
        />
        <div className="foot">{followUpFooter(limit)}</div>
      </Card>
    </div>
  );
}

/** The daily roster (attendance.js:112-118); filters only for canManage. */
function RosterCard({
  manage,
  today,
  day,
  setDay,
  dept,
  setDept,
  roster,
}: {
  manage: boolean;
  today: IsoDate;
  day: IsoDate;
  setDay: (d: IsoDate) => void;
  dept: string;
  setDept: (id: string) => void;
  roster: RosterResponse | undefined;
}): React.JSX.Element {
  const [rp, setRp] = useState('');
  const { data: departments = [] } = useDepartments();
  const rows = roster?.rows ?? [];
  // An employee outside the department filter is dropped (attendance.js:114).
  const who = manage && rows.some((r) => r.person.id === rp) ? rp : '';
  const list = who ? rows.filter((r) => r.person.id === who) : rows;
  const nav = (to: IsoDate | null | undefined, dir: 'left' | 'right', label: string) => (
    <button
      type="button"
      className="iconbtn sm"
      aria-label={label}
      disabled={!to}
      onClick={() => {
        if (to) setDay(to);
      }}
    >
      <Icon name={dir === 'left' ? 'chevleft' : 'chevright'} />
    </button>
  );

  return (
    <section className="card roster">
      <header>
        {nav(roster?.previousWorkingDay, 'left', 'Previous working day')}
        <h2 className="dayname">{fmt(day, { weekday: 'long', month: 'short', day: 'numeric' })}</h2>
        {nav(roster?.nextWorkingDay, 'right', 'Next working day')}
        {day !== today ? (
          <Button
            cls="sm"
            onClick={() => {
              setDay(today);
            }}
          >
            Today
          </Button>
        ) : null}
        {manage ? (
          <div className="right">
            <Select
              filter
              label="Department"
              options={[
                { value: '', label: 'All departments' },
                // Only departments people belong to (attendance.js:117).
                ...departments
                  .filter((d) => d.memberCount > 0 || d.lead)
                  .map((d) => ({ value: d.id, label: d.name })),
              ]}
              value={dept}
              onChange={setDept}
            />
            <Select
              filter
              label="Employee"
              options={[
                { value: '', label: 'All employees' },
                ...rows.map((r) => ({ value: r.person.id, label: r.person.fullName })),
              ]}
              value={who}
              onChange={setRp}
            />
          </div>
        ) : null}
      </header>
      <Table
        columns={[
          { label: 'Employee' },
          { label: 'Department' },
          { label: 'Clock in' },
          { label: 'Clock out' },
          { label: 'Worked', className: 'num' },
          { label: 'Result' },
        ]}
        rows={list.map((r) => ({
          key: r.person.id,
          cells: [
            <PersonCell key="p" person={r.person} />,
            r.person.departmentName ?? '',
            inText(r.day),
            outText(r.day),
            workedText(r.day),
            <>
              <DayResultChip day={r.day} />
              {r.day.corrected ? (
                <>
                  {' '}
                  <Chip kind="info">Corrected</Chip>
                </>
              ) : null}
            </>,
          ],
        }))}
        empty="No matching employees"
      />
      <div className="foot">
        Showing {list.length} of {roster?.poolSize ?? 0} employees
      </div>
    </section>
  );
}

/** Monthly attendance history with the employee picker (attendance.js:103, 108). */
function TeamHistory({ team }: { team: PersonRef[] }): React.JSX.Element | null {
  const [emp, setEmp] = useState('');
  const [pick, setPick] = useState<{ y: number; m: number } | null>(null);
  const p = team.find((x) => x.id === emp) ?? team[0];
  const month = pick ? monthKey(pick.y, pick.m) : '';
  const { data } = useAttendanceMonth(p?.id ?? '', month);

  if (!p || !data) return null;

  return (
    <div className="grid">
      <AttendanceHistoryCard
        data={data}
        onMonthChange={setPick}
        extra={
          <Select
            filter
            label="Employee"
            options={team.map((x) => ({ value: x.id, label: x.fullName }))}
            value={p.id}
            onChange={setEmp}
          />
        }
      />
    </div>
  );
}

/** Team attendance (attendance.js:97-109). */
export default function TeamAttendancePage(): React.JSX.Element {
  const actor = useActor();
  const manage = canManage(actor);
  const today = useToday();
  const { data: team } = useReports();
  const { data: time } = useOfficeTime();
  const [day, setDay] = useState<IsoDate>(today);
  const [dept, setDept] = useState('');
  const { data: roster } = useRoster(day, manage ? dept : '');

  if (team?.length === 0)
    return (
      <>
        <TeamHead tab="team" />
        <div className="card">
          <div className="empty">
            <b>No team members yet</b>
          </div>
        </div>
      </>
    );

  const k = roster?.kpis;

  return (
    <>
      <TeamHead tab="team" />
      {k ? (
        <div className="kpis">
          <Kpi label="Clocked in" value={`${String(k.clockedIn)} of ${String(k.total)}`} />
          <Kpi label="Late" value={k.late} />
          <Kpi label="On leave" value={k.onLeave} />
          <Kpi label="Not clocked in" value={k.notClockedIn} />
        </div>
      ) : null}
      {manage ? <CorrectionsCard /> : null}
      {time ? <FollowUpsCard limit={time.current.monthlyLateLimit} /> : null}
      <div className="grid">
        <RosterCard
          manage={manage}
          today={today}
          day={day}
          setDay={setDay}
          dept={dept}
          setDept={setDept}
          roster={roster}
        />
      </div>
      {team ? <TeamHistory team={team} /> : null}
    </>
  );
}
