import { canManage, clock, fmt, wd } from '@repo/domain';
import type { CorrectionRow, IsoDate, RosterResponse } from '@repo/types';
import { useState } from 'react';

import { useDialog } from '@/app/dialog-url';
import { Button } from '@/design/button';
import { Card } from '@/design/card';
import { Chip } from '@/design/chip';
import { FileLink } from '@/design/file-viewer';
import { Icon } from '@/design/icons';
import { Kpi } from '@/design/kpi';
import { Select } from '@/design/select';
import { Table } from '@/design/table';
import { useToast } from '@/design/toast-context';
import { useActor } from '@/features/auth';
import { useDepartments, useReports } from '@/features/people';
import { errorText } from '@/lib/api-client';
import { useToday } from '@/lib/clock';

import { fetchAttendanceExport, useCorrectionHistory, useCorrections, useRoster } from './api';
import { downloadCsv } from './csv';
import { inText, outText, workedText } from './format';
import { MonthlyCard } from './monthly-card';
import { DayResultChip, lateCells, PersonCell } from './parts';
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
          <small className="pnote">
            <FileLink file={c.evidence}>{c.evidence.name}</FileLink>
          </small>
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

/** Decided corrections and exceptions, newest first (`correctionHistory`, attendance.js). */
function CorrectionHistoryCard(): React.JSX.Element {
  const { data = [] } = useCorrectionHistory();

  return (
    <div className="grid">
      <Card title="Correction history">
        <Table
          columns={[
            { label: 'Employee' },
            { label: 'Day' },
            { label: 'Type' },
            { label: 'Recorded' },
            { label: 'Requested' },
            { label: 'Decision', className: 'wrap' },
          ]}
          rows={data.map((x) => ({
            key: x.id,
            cells: [
              <PersonCell key="p" person={x.person} />,
              wd(x.date),
              x.type,
              x.recorded,
              x.requested,
              <>
                <Chip kind={x.decision === 'APPROVED' ? 'ok' : 'bad'}>
                  {x.decision === 'APPROVED' ? 'Approved' : 'Rejected'}
                </Chip>
                <small className="pnote">
                  {[x.decidedByName, x.decidedOn ? fmt(x.decidedOn) : null]
                    .filter(Boolean)
                    .join(', ')}
                  {x.note ? `: ${x.note}` : ''}
                </small>
              </>,
            ],
          }))}
          empty="No decided corrections yet"
        />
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
          { label: 'Worked' },
          { label: 'Result' },
          { label: 'Late this month' },
          { label: 'Action', className: 'num' },
        ]}
        rows={list.map((r) => ({
          key: r.person.id,
          cells: [
            <PersonCell key="p" person={r.person} />,
            r.person.departmentName ?? '',
            inText(r.day),
            outText(r.day),
            { content: workedText(r.day) || 'None', className: 'wk' },
            <>
              <DayResultChip day={r.day} />
              {r.day.corrected ? (
                <>
                  {' '}
                  <Chip kind="info">Corrected</Chip>
                </>
              ) : null}
            </>,
            ...lateCells(r, roster?.lateLimit ?? 0),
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

/** Team attendance (attendance.js:97-109). */
export default function TeamAttendancePage(): React.JSX.Element {
  const actor = useActor();
  const manage = canManage(actor);
  const today = useToday();
  const { data: team } = useReports();
  const toast = useToast();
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
  const onExport = async () => {
    try {
      downloadCsv(await fetchAttendanceExport(day.slice(0, 7)));
      toast('Attendance CSV downloaded');
    } catch (cause) {
      toast(errorText(cause));
    }
  };

  return (
    <>
      <TeamHead
        tab="team"
        extra={
          manage ? (
            <Button icon="download" onClick={() => void onExport()}>
              Export CSV
            </Button>
          ) : undefined
        }
      />
      {k ? (
        <div className="kpis">
          <Kpi
            label="Clocked In"
            value={`${String(k.clockedIn)} of ${String(k.total)}`}
            note={`${String(k.onTime)} on time, ${String(k.grace)} grace time, ${String(k.late)} late`}
          />
          <Kpi label={day === today ? 'Not In Yet' : 'No clock in'} value={k.notClockedIn} />
          <Kpi label="On Leave" value={k.onLeave} />
        </div>
      ) : null}
      {manage ? (
        <>
          <CorrectionsCard />
          <CorrectionHistoryCard />
        </>
      ) : null}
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
      <div className="grid">
        <MonthlyCard manage={manage} />
      </div>
    </>
  );
}
