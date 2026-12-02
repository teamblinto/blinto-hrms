import { AWARD_LABEL, dayLabel, isLate, lateNote, MONTHS, wd } from '@repo/domain';
import type { AttendanceDay, AttendanceMonth, CorrectionSummary } from '@repo/types';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';

import { useDialog } from '@/app/dialog-url';
import { Card } from '@/design/card';
import { Chip } from '@/design/chip';
import { Kpi } from '@/design/kpi';
import { Meter } from '@/design/meter';
import { Table } from '@/design/table';
import { useSession } from '@/features/auth';

import { inText, outText, workedText } from './format';
import { DayResultChip, MonthPicks } from './parts';

/** The Correction column chip (attendance.js:82). */
function CorrectionNote({ c }: { c: CorrectionSummary }): React.JSX.Element {
  // HR's "Mark as exception instead" turns a time correction into an exception (attendance.js:169).
  const ex = c.kind === 'EXCEPTION' || c.approvedAsException;
  const text =
    c.status === 'PENDING'
      ? ex
        ? 'Exception pending'
        : 'Correction pending'
      : c.status === 'APPROVED'
        ? ex
          ? 'Exception approved'
          : 'Corrected'
        : ex
          ? 'Exception rejected'
          : 'Correction rejected';

  return (
    <>
      <Chip kind={c.status === 'PENDING' ? 'warn' : c.status === 'APPROVED' ? 'info' : 'bad'}>
        {text}
      </Chip>
      {c.status === 'REJECTED' ? (
        <>
          <br />
          <small>{c.decisionNote}</small>
        </>
      ) : null}
    </>
  );
}

/** Result cell shared by the history card and the roster. */
export function ResultCell({
  day,
  own,
  markHref,
}: {
  day: AttendanceDay;
  /** The viewer's own record: no "Corrected" chip, no exception link. */
  own: boolean;
  markHref?: string;
}): React.JSX.Element {
  return (
    <>
      <DayResultChip day={day} />
      {day.lateNo !== null && day.lateStep ? (
        <small className="pnote">{lateNote(day.lateNo, day.lateStep)}</small>
      ) : null}
      {!own && day.corrected ? (
        <>
          {' '}
          <Chip kind="info">Corrected</Chip>
        </>
      ) : null}
      {day.exception ? <small className="pnote">{day.exception.note}</small> : null}
      {!own && day.canMarkException && markHref ? (
        <Link className="link pfix" to={markHref}>
          Mark as exception
        </Link>
      ) : null}
    </>
  );
}

/**
 * `historyCard` (attendance.js:76-86). `bare` hides the pickers and shows "Attendance in
 * {Month}" (member detail); `extra` is put before the Month/Year picks (the employee picker).
 */
export function AttendanceHistoryCard({
  data,
  onMonthChange,
  extra,
  bare = false,
}: {
  data: AttendanceMonth;
  onMonthChange?: (pick: { y: number; m: number }) => void;
  extra?: ReactNode;
  bare?: boolean;
}): React.JSX.Element {
  const { user } = useSession();
  const dialog = useDialog();
  const own = data.person.id === user.id;
  const fix = own && data.person.role !== 'OWNER';
  const y = data.month.slice(0, 4);
  const monthName = MONTHS[Number(data.month.slice(5)) - 1] ?? '';
  const days = data.days;
  const cnt = (f: (d: AttendanceDay) => boolean) => days.filter(f).length;
  const sum = ` ${String(cnt((d) => d.clockIn !== null && !isLate(d.status)))} on time, ${String(cnt((d) => isLate(d.status)))} late, ${String(cnt((d) => d.status === 'leave'))} on leave.`;
  const title = bare ? (
    `Attendance in ${monthName}`
  ) : own ? (
    `My attendance, ${monthName} ${y}`
  ) : (
    <>
      Monthly attendance
      <small className="h2sub">
        {data.person.fullName}, {monthName} {y}
      </small>
    </>
  );

  return (
    <Card
      title={title}
      className="myatt"
      right={
        bare ? undefined : (
          <MonthPicks
            range={data}
            value={data.month}
            onChange={(p) => onMonthChange?.(p)}
            extra={extra}
          />
        )
      }
    >
      <Table
        columns={[
          { label: 'Day' },
          { label: 'Clock in' },
          { label: 'Clock out' },
          { label: 'Worked', className: 'num' },
          { label: 'Result' },
          ...(fix ? [{ label: 'Correction' }] : []),
        ]}
        rows={[...days].reverse().map((d) => ({
          key: d.date,
          cells: [
            <strong key="d">{wd(d.date)}</strong>,
            inText(d),
            outText(d),
            workedText(d),
            <ResultCell
              key="r"
              day={d}
              own={own}
              markHref={dialog.href('attexc', { id: `${data.person.id}|${d.date}` })}
            />,
            ...(fix
              ? [
                  <>
                    {d.correction ? <CorrectionNote c={d.correction} /> : null}
                    {d.canRequestCorrection ? (
                      <Link
                        className="link"
                        to={dialog.href('correct', { id: d.date })}
                        aria-label={`Request a correction for ${wd(d.date)}`}
                      >
                        Request correction
                      </Link>
                    ) : null}
                  </>,
                ]
              : []),
          ],
        }))}
      />
      <div className="foot">
        {days.length} working days.{sum}
        {fix && data.month === data.lastMonth
          ? ' You can request a correction for the latest 2 working days.'
          : ''}
      </div>
    </Card>
  );
}

/** `monthOverview` (attendance.js:48-56): score, late days, leave taken, award. */
export function MonthOverview({ data }: { data: AttendanceMonth }): React.JSX.Element {
  const k = data.kpis;
  const cur = data.month === data.lastMonth;
  const won = data.award ? AWARD_LABEL[data.award.award] : 'None';

  return (
    <div className="kpis">
      <Kpi
        label="Attendance score"
        value={k.scored ? `${String(Math.round((k.scoredOk / k.scored) * 100))}%` : 'No data'}
      >
        {k.scored ? (
          <Meter
            parts={[['c-blue', k.scoredOk, 'On time']]}
            total={k.scored}
            label="On time days"
          />
        ) : null}
      </Kpi>
      <Kpi label="Late days" value={k.lateCount} />
      <Kpi label="Leave taken" value={dayLabel(k.leaveDays)} />
      <Kpi
        label={cur ? 'Award this month' : 'Award'}
        value={won}
        note={cur && won !== 'None' ? 'On track, month not over' : ''}
      />
    </div>
  );
}
