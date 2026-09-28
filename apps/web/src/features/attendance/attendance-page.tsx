import type { AttendanceDay } from '@repo/types';
import { useSearchParams } from 'react-router-dom';

import downloadIcon from '@/assets/icons/download.svg';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EnumBadge } from '@/components/ui/enum-badge';
import { Field } from '@/components/ui/field';
import { Icon } from '@/components/ui/icon';
import { Input, Select } from '@/components/ui/input';
import { PageHeader } from '@/components/ui/page-header';
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/states';
import { DataTable, TableHeadRow, TableRow, Td, Th } from '@/components/ui/table';
import { exportsApi } from '@/data/api';
import { toClockTime } from '@/data/adapters';
import {
  useAttendanceScore,
  useEmployeeAttendance,
  useEmployees,
  useLeaveScore,
  useMarkAbsence,
  useMyReports,
} from '@/data/queries';
import { useToast } from '@/components/ui/toast-context';
import { ApiError } from '@/lib/api-client';
import { can } from '@/features/auth/permissions';
import { AttendanceScoreCard } from '@/features/dashboard/attendance-score-card';
import { LeaveScoreCard } from '@/features/dashboard/leave-score-card';
import { useCurrentUser } from '@/features/auth/session-context';
import { cn } from '@/lib/cn';
import { formatDurationFromSeconds } from '@/lib/format';
import { humanizeEnum } from '@/lib/labels';
import { useExport } from '@/lib/use-export';

import {
  countByStatus,
  isoDay,
  PRESENT_STATUSES,
  rangeFor,
  type RangePreset,
} from './attendance-range';

/** The windows offered, in the order they are offered. `custom` opens the two date fields. */
const PRESETS: { label: string; value: RangePreset }[] = [
  { label: 'Last 5 days', value: '5' },
  { label: 'Last 7 days', value: '7' },
  { label: 'Last 15 days', value: '15' },
  { label: 'Last 30 days', value: '30' },
  { label: 'Custom range', value: 'custom' },
];

/**
 * What the status filter can be set to.
 *
 * `PRESENT` is the one that is not a stored value: it is the three ways of having come in --
 * on time, inside the grace period, late -- and is what somebody means by "show me the days
 * I was here". The rest are the classifications the server records or derives, worded as
 * the badges word them so the filter and the column agree.
 */
const STATUS_FILTERS: { label: string; value: string }[] = [
  { label: 'Present', value: 'PRESENT' },
  { label: 'On time', value: 'ON_TIME' },
  { label: 'Within grace', value: 'BUFFER' },
  { label: 'Late', value: 'LATE' },
  { label: 'Absent', value: 'ABSENT' },
  { label: 'On leave', value: 'ON_LEAVE' },
  { label: 'Holiday', value: 'HOLIDAY' },
];

const WEEKDAY = new Intl.DateTimeFormat('en-US', { weekday: 'short' });
const DAY_MONTH = new Intl.DateTimeFormat('en-US', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
});

function matchesFilter(day: AttendanceDay, filter: string): boolean {
  if (filter === '') {
    return true;
  }

  if (filter === 'PRESENT') {
    return day.attendanceStatus !== null && PRESENT_STATUSES.has(day.attendanceStatus);
  }

  return day.attendanceStatus === filter;
}

/**
 * A person's attendance, day by day.
 *
 * The four questions somebody arrives with are the four controls: whose, how far back, which
 * kind of day, and a way to take it away as a file. Every one of them lives in the URL rather
 * than in component state, so a manager can send "Mukta, last thirty days, late arrivals" as
 * a link and the recipient opens the same view -- and so the browser's Back button steps
 * through filters the way a person expects it to.
 *
 * Whose is decided by role and enforced by the server. An employee's `?employee=` is ignored
 * here and would be refused by the API anyway; HR and administrators get the picker, and the
 * endpoint checks `attendance:read:any` on the id they choose.
 *
 * The status filter is applied on the client. The series for a range is at most a year of
 * rows and is already in memory, and filtering it here is what lets the counts above the
 * table describe the whole range while the table shows a slice of it -- the count is what
 * tells you there were three late days; the filter is what shows you which.
 */
export function AttendancePage(): React.JSX.Element {
  const user = useCurrentUser();
  /*
   * Who else this person may look at.
   *
   * `attendance:read:any` is everybody. Short of that, a manager may look at their own
   * reports -- they have to see the days to judge them -- and the server admits them to
   * exactly those. Both are "manager" for the layout; only the picker's contents differ.
   */
  const seesEveryone = can(user, 'attendance:read:any');
  const managesReports = can(user, 'leave:approve:reports');
  const manager = seesEveryone || managesReports;
  const [params, setParams] = useSearchParams();

  // The URL is the state. Read with defaults; written back without the defaults, so a fresh
  // visit has a clean address and only the choices somebody actually made are in it.
  const employeeId = manager ? (params.get('employee') ?? user.id) : user.id;
  const preset = (params.get('range') ?? '7') as RangePreset;
  const status = params.get('status') ?? '';
  const customFrom = params.get('from') ?? '';
  const customTo = params.get('to') ?? '';

  function update(patch: Record<string, string>): void {
    const next = new URLSearchParams(params);

    for (const [key, value] of Object.entries(patch)) {
      if (value === '') {
        next.delete(key);
      } else {
        next.set(key, value);
      }
    }

    setParams(next, { replace: true });
  }

  const today = isoDay(new Date());
  const range = rangeFor(preset, customFrom, customTo, today);

  const employees = useEmployees({ pageSize: 100 }, seesEveryone);
  const reports = useMyReports(managesReports);
  const markAbsence = useMarkAbsence();
  const toast = useToast();
  /*
   * Whether the person on screen reports to the reader, which is what puts the absence
   * controls on their days. Decided from the reports list rather than from a capability:
   * HR can read anybody and mark nobody, and a manager can mark exactly the people the
   * server sent back as theirs.
   */
  const marksAbsences =
    employeeId !== user.id && (reports.data ?? []).some((person) => person.id === employeeId);
  /** The people the picker offers: the whole organisation, or the reader's own reports. */
  const pickable = seesEveryone ? (employees.data?.items ?? []) : (reports.data ?? []);

  function setMark(day: AttendanceDay, marked: boolean): void {
    markAbsence.mutate(
      { userId: employeeId, date: day.attendanceDate, marked },
      {
        onError: (error) => {
          toast.error(marked ? 'Not marked' : 'Mark not withdrawn', {
            description: error instanceof ApiError ? error.message : 'Please try again.',
          });
        },
        onSuccess: () => {
          toast.success(marked ? 'Marked as an unauthorised absence' : 'Mark withdrawn', {
            description: marked
              ? 'It costs twenty points on their attendance score for the month.'
              : 'The day is unconfirmed again and costs nothing.',
          });
        },
      },
    );
  }
  const history = useEmployeeAttendance(
    employeeId,
    range?.from ?? '',
    range?.to ?? '',
    range !== null,
  );
  const csv = useExport();
  // Its own state, so exporting one person does not grey out the other button.
  const everyoneCsv = useExport();
  /*
   * The score for whoever is on screen, for the month the chosen window ends in.
   *
   * Anchored to the range rather than to today, so somebody reading August's history is shown
   * August's score. A range that crosses a month boundary takes the later one, which is the
   * month the reader is working towards.
   */
  const scoreMonth = (range?.to ?? today).slice(0, 7);
  const score = useAttendanceScore(
    employeeId === user.id ? undefined : employeeId,
    scoreMonth,
    range !== null,
  );
  /*
   * The leave score beside it, for the same person and month.
   *
   * A colleague's needs `leave:read:any`, which is not the capability that opened this page,
   * so it is asked for only when the server would answer: your own always, somebody else's
   * for whoever may read everybody's leave.
   */
  const leaveScore = useLeaveScore(
    employeeId === user.id ? undefined : employeeId,
    scoreMonth,
    range !== null && (employeeId === user.id || can(user, 'leave:read:any')),
  );

  const days = history.data ?? [];
  const visible = days.filter((day) => matchesFilter(day, status));
  const counts = countByStatus(days);

  const subject =
    manager && employeeId !== user.id
      ? (employees.data?.items.find((person) => person.id === employeeId)?.fullName ??
        'this employee')
      : 'you';

  return (
    <>
      <PageHeader
        title="Attendance"
        description={
          manager
            ? "Day-by-day attendance for anyone in the organisation. Pick a person, a window, and the kind of day you're looking for."
            : 'Your attendance, day by day: when you clocked in, how long you worked, and how each day was classified.'
        }
        actions={
          <span className="flex flex-wrap items-center gap-2">
            <Button
              variant="secondary"
              className="rounded-lg"
              disabled={csv.isPending || range === null}
              leadingIcon={<Icon src={downloadIcon} size={16} />}
              onClick={() => {
                if (range) {
                  /*
                   * Always scoped to the person on screen. The endpoint gives the whole
                   * organisation when no id is sent, and a button sitting under one person's
                   * name must not quietly hand over everybody's.
                   */
                  csv.run(() => exportsApi.attendanceSummary(range.from, range.to, employeeId));
                }
              }}
            >
              {csv.isPending ? 'Preparing…' : 'Export CSV'}
            </Button>

            {/*
              The whole workforce, and only for somebody who may already read it. A separate
              button rather than an "everyone" entry in the picker above, because that picker
              drives the table as well -- and the table is one person's days.
            */}
            {seesEveryone ? (
              <Button
                variant="secondary"
                className="rounded-lg"
                disabled={everyoneCsv.isPending || range === null}
                leadingIcon={<Icon src={downloadIcon} size={16} />}
                onClick={() => {
                  if (range) {
                    everyoneCsv.run(() => exportsApi.attendanceSummary(range.from, range.to));
                  }
                }}
              >
                {everyoneCsv.isPending ? 'Preparing…' : 'Export everyone'}
              </Button>
            ) : null}
          </span>
        }
      />

      {(csv.error ?? everyoneCsv.error) ? (
        <p role="alert" className="text-sm text-danger-500">
          {csv.error ?? everyoneCsv.error}
        </p>
      ) : null}

      <Card className="flex flex-col gap-5 p-5 sm:p-6">
        <div
          className={cn('grid gap-4 sm:grid-cols-2', manager ? 'xl:grid-cols-4' : 'xl:grid-cols-3')}
        >
          {manager ? (
            <Field label="Employee">
              {(props) => (
                <Select
                  {...props}
                  value={employeeId}
                  options={[
                    { label: `${user.name} (you)`, value: user.id },
                    ...pickable
                      .filter((person) => person.id !== user.id)
                      .map((person) => ({ label: person.fullName, value: person.id })),
                  ]}
                  onChange={(event) => {
                    update({ employee: event.target.value === user.id ? '' : event.target.value });
                  }}
                />
              )}
            </Field>
          ) : null}

          <Field label="Period">
            {(props) => (
              <Select
                {...props}
                value={preset}
                options={PRESETS}
                onChange={(event) => {
                  update({ range: event.target.value === '7' ? '' : event.target.value });
                }}
              />
            )}
          </Field>

          <Field label="Status">
            {(props) => (
              <Select
                {...props}
                value={status}
                placeholder="All days"
                options={STATUS_FILTERS}
                onChange={(event) => {
                  update({ status: event.target.value });
                }}
              />
            )}
          </Field>

          {preset === 'custom' ? (
            <div className="grid grid-cols-2 gap-3 sm:col-span-2 xl:col-span-1">
              <Field label="From">
                {(props) => (
                  <Input
                    {...props}
                    type="date"
                    value={customFrom}
                    max={customTo || today}
                    onChange={(event) => {
                      update({ from: event.target.value });
                    }}
                  />
                )}
              </Field>
              <Field label="To">
                {(props) => (
                  <Input
                    {...props}
                    type="date"
                    value={customTo}
                    min={customFrom || undefined}
                    max={today}
                    onChange={(event) => {
                      update({ to: event.target.value });
                    }}
                  />
                )}
              </Field>
            </div>
          ) : null}
        </div>

        {/*
          The whole range at a glance, and a second way to filter it.

          Each chip is a button that sets the status filter, and the active one is drawn in
          its own colour. Counts describe the unfiltered range on purpose: "3 late" beside a
          table filtered to late arrivals is what confirms the filter is showing everything
          it should.
        */}
        {range && days.length > 0 ? (
          <div className="flex flex-wrap gap-2" role="group" aria-label="Filter by status">
            <SummaryChip
              label="Present"
              count={counts.present}
              active={status === 'PRESENT'}
              onClick={() => update({ status: status === 'PRESENT' ? '' : 'PRESENT' })}
            />
            {(['ON_TIME', 'BUFFER', 'LATE', 'ABSENT', 'ON_LEAVE', 'HOLIDAY'] as const).map(
              (value) => (
                <SummaryChip
                  key={value}
                  label={humanizeEnum(value)}
                  count={counts.byStatus[value]}
                  active={status === value}
                  onClick={() => update({ status: status === value ? '' : value })}
                />
              ),
            )}
          </div>
        ) : null}
      </Card>

      {/*
        The score for the person on screen, above the day-by-day list it is counted from.

        Placed here rather than only on the dashboard because this is where somebody is
        actually looking at an employee's attendance: a figure and the days behind it belong on
        one screen, or checking the first means going to find the second.
      */}
      {score.data || leaveScore.data ? (
        <div className="grid gap-4 sm:gap-6 md:grid-cols-2">
          {score.data ? <AttendanceScoreCard score={score.data} seesEveryone={false} /> : null}
          {leaveScore.data ? <LeaveScoreCard score={leaveScore.data} seesEveryone={false} /> : null}
        </div>
      ) : null}

      {range === null ? (
        <Card>
          <EmptyState
            title="Choose both dates"
            description="A custom range needs a start and an end, with the start first."
          />
        </Card>
      ) : history.isPending ? (
        <LoadingState cards={1} className="xl:grid-cols-1" />
      ) : history.error ? (
        <ErrorState
          title="Could not load this attendance"
          description="The server did not answer, or you may not be allowed to see this person's record."
        />
      ) : (
        <Card className="overflow-hidden">
          <div className="flex flex-wrap items-baseline justify-between gap-2 px-5 pt-5 sm:px-6">
            <h2 className="font-display text-lg font-bold tracking-tight text-ink-900">
              {`${DAY_MONTH.format(new Date(`${range.from}T12:00:00Z`))} – ${DAY_MONTH.format(new Date(`${range.to}T12:00:00Z`))}`}
            </h2>
            <p className="text-sm text-ink-400">
              {status === ''
                ? `${String(days.length)} ${days.length === 1 ? 'day' : 'days'} for ${subject}`
                : `${String(visible.length)} of ${String(days.length)} days`}
            </p>
          </div>

          {visible.length === 0 ? (
            <EmptyState
              title={
                status === '' ? 'Nothing recorded in this window' : 'No days match that filter'
              }
              description={
                status === ''
                  ? 'Working days that have already passed show here, including absences. Weekends are left out.'
                  : 'Clear the status filter to see every day in the range.'
              }
            />
          ) : (
            <DataTable
              label={`Attendance for ${subject}`}
              minWidth={640}
              className="mt-4"
              head={
                <TableHeadRow>
                  <Th variant="strong" className="pl-6">
                    Date
                  </Th>
                  <Th variant="strong">Clock in</Th>
                  <Th variant="strong">Clock out</Th>
                  <Th variant="strong">Hours</Th>
                  <Th variant="strong">Status</Th>
                  <Th variant="strong" className="pr-6">
                    Note
                  </Th>
                </TableHeadRow>
              }
            >
              {visible.map((day) => {
                const date = new Date(`${day.attendanceDate}T12:00:00Z`);

                return (
                  <TableRow key={day.id}>
                    <Td label="Date" className="pl-6">
                      <span className="block font-semibold text-ink-900">
                        {WEEKDAY.format(date)}
                      </span>
                      <span className="block text-xs text-ink-400">{DAY_MONTH.format(date)}</span>
                    </Td>
                    <Td label="Clock in" className="tabular-nums">
                      {toClockTime(day.firstClockInAt) ?? '—'}
                    </Td>
                    <Td label="Clock out" className="tabular-nums">
                      {toClockTime(day.lastClockOutAt) ?? '—'}
                    </Td>
                    <Td label="Hours" className="tabular-nums">
                      {day.totalWorkSeconds > 0
                        ? formatDurationFromSeconds(day.totalWorkSeconds)
                        : '—'}
                    </Td>
                    <Td label="Status">
                      {day.attendanceStatus ? (
                        <EnumBadge value={day.attendanceStatus} dot />
                      ) : (
                        <span className="text-ink-400">—</span>
                      )}
                      {/*
                        Whether a gap actually counts. A day missed with no leave asked for
                        does, on its own; one under a request still waiting or refused does
                        not, unless the manager marked it -- and the reader is told which.
                      */}
                      {day.unauthorizedAbsence ? (
                        <span className="mt-1 block text-xs font-semibold text-danger-500">
                          {day.unauthorizedAbsence.source === 'NO_REQUEST'
                            ? 'Unauthorised · no leave requested'
                            : `Unauthorised · marked by ${day.unauthorizedAbsence.markedBy?.fullName ?? 'their manager'}`}
                        </span>
                      ) : day.attendanceStatus === 'ABSENT' ? (
                        <span className="mt-1 block text-xs text-ink-400">
                          {score.data && day.attendanceDate < score.data.countedFrom
                            ? 'Before the score began · not counted'
                            : 'Leave requested · not counted here'}
                        </span>
                      ) : null}
                    </Td>
                    <Td label="Note" className="max-w-xs pr-6 text-sm text-ink-500">
                      {/*
                        The explanation for a day with nothing recorded -- the holiday's name,
                        the leave type -- and HR's comment on a corrected one. The review flag
                        is stated here too: it means the recorded clock-out was the system's
                        guess, not the person's.
                      */}
                      {day.requiresReview ? (
                        <span className="text-warning-600">Closed automatically · awaiting HR</span>
                      ) : (
                        (day.unauthorizedAbsence?.note ?? day.note ?? '')
                      )}
                      {/*
                        The manager's call, on their own reports' days. One button that reads
                        as what it will do, because "mark" and "unmark" on a toggle is a coin
                        flip somebody has to check the result of. Not offered on a day that
                        already counts on its own: there is nothing a mark would add.
                      */}
                      {marksAbsences &&
                      day.attendanceDate < today &&
                      (!score.data || day.attendanceDate >= score.data.countedFrom) &&
                      day.unauthorizedAbsence?.source !== 'NO_REQUEST' ? (
                        <button
                          type="button"
                          disabled={markAbsence.isPending}
                          onClick={() =>
                            setMark(day, day.unauthorizedAbsence?.source !== 'MANAGER')
                          }
                          className="mt-1 block rounded text-xs font-medium text-brand-600 underline decoration-brand-300 underline-offset-4 hover:text-brand-700 disabled:text-ink-300"
                        >
                          {day.unauthorizedAbsence?.source === 'MANAGER'
                            ? 'Withdraw mark'
                            : 'Mark unauthorised absence'}
                        </button>
                      ) : null}
                    </Td>
                  </TableRow>
                );
              })}
            </DataTable>
          )}
        </Card>
      )}
    </>
  );
}

interface SummaryChipProps {
  label: string;
  count: number;
  active: boolean;
  onClick: () => void;
}

function SummaryChip({ active, count, label, onClick }: SummaryChipProps): React.JSX.Element {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        'inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-sm transition-all duration-200 ease-out',
        active
          ? 'border-brand-500 bg-brand-50 font-semibold text-brand-700'
          : 'border-line-300 bg-white text-ink-600 hover:border-brand-200 hover:text-ink-900',
      )}
    >
      {label}
      <span
        className={cn(
          'rounded-full px-1.5 text-xs font-bold tabular-nums',
          active ? 'bg-brand-500 text-white' : 'bg-surface-subtle text-ink-500',
        )}
      >
        {count}
      </span>
    </button>
  );
}
