import type { LeaveOutcome } from '@repo/types';
import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';

import eyeIcon from '@/assets/icons/eye.svg';
import { Button, IconButton } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Field } from '@/components/ui/field';
import { Icon } from '@/components/ui/icon';
import { Input, Select } from '@/components/ui/input';
import { PageHeader, SectionHeading } from '@/components/ui/page-header';
import { EmptyState } from '@/components/ui/states';
import { TableFooter } from '@/components/ui/pagination';
import { DataTable, TableHeadRow, TableRow, Td, Th } from '@/components/ui/table';
import { toLeaveRequest, toTeamLeaveRequest } from '@/data/adapters';
import type { LeaveHistoryFilters } from '@/data/api';
import {
  useEmployees,
  useLeaveHistory,
  useLeaveRequestById,
  useLeaveSummary,
  useLeaveTypes,
  usePendingLeaveRequests,
  useTeamConflicts,
} from '@/data/queries';
import type { LeaveRequest } from '@/data/types';
import { can } from '@/features/auth/permissions';
import { useCurrentUser } from '@/features/auth/session-context';
import { useClearLeaveNotifications } from '@/features/notifications/use-clear-section';
import { formatLongDate } from '@/lib/format';

import { groupByFilingDay } from './leave-day-sections';
import { LeaveExportButton } from './leave-export-button';
import { LeaveOutcomeCards } from './leave-outcome-cards';
import { LeaveRequestDialog } from './leave-request-dialog';
import { describeDuration } from './leave-duration';
import { PendingLeaveCard } from './pending-leave-card';
import { LeaveStatusBadge } from './leave-status-badge';
import { TeamConflictsCard } from './team-conflicts-card';

const PAGE_SIZE = 20;

/** The statuses worth filtering by, in the order a decision reaches them. */
const STATUSES: { label: string; value: string }[] = [
  { label: 'Pending', value: 'PENDING' },
  { label: 'Approved', value: 'APPROVED' },
  { label: 'Rejected', value: 'REJECTED' },
  { label: 'Withdrawn', value: 'CANCELLED' },
];

/**
 * Everybody else's leave requests: the organisation's for HR and administrators, your
 * reports' for a manager. Never your own, which My Leaves shows.
 *
 * Both read the same endpoint, and the scoping is the server's: without `leave:read:any` it
 * narrows the result to the people the caller oversees whatever is asked for, so this
 * screen cannot be used to widen anybody's view by removing a filter. For a manager this is
 * the only place their reports' leave is listed -- who asked, why, and when -- because a
 * request that approved itself never passed through their queue. Withdrawn and cancelled
 * requests stay listed: that somebody asked is part of the record, whatever came of it.
 *
 * Opened on one request when the address names it (`?request=`), which is how a
 * notification lands the reader on the thing it was about rather than on page one.
 *
 * The four filters are the four questions somebody actually arrives with -- who, what kind,
 * when, and how it ended -- and they compose, because the real question is usually two of
 * them at once ("did Mukta take any sick leave in the last quarter"). They are applied by the
 * database rather than to a page of results, so paging through a filtered history stays
 * correct past the first twenty rows.
 */
export function LeaveHistoryPage(): React.JSX.Element {
  const [page, setPage] = useState(1);
  /*
   * The row being read in full.
   *
   * The same dialog My Leaves opens, deliberately: a leave request has one detail view, and
   * a second one written for HR would be the same fields drifting apart. It knows who is
   * looking -- it compares the request's owner against the signed-in user -- so it offers
   * editing to the person who filed it and reads as a record to everybody else.
   */
  const [openRequest, setOpenRequest] = useState<LeaveRequest | null>(null);
  const [params, setParams] = useSearchParams();
  const linked = useLeaveRequestById(params.get('request'));
  /*
   * The row the reader chose wins; otherwise the one the address names. Derived rather than
   * copied into state, so closing the linked one is a matter of dropping it from the
   * address -- which also stops the fetch -- with no second copy to keep in step.
   */
  const shown = openRequest ?? (linked.data ? toLeaveRequest(linked.data) : null);

  const [userId, setUserId] = useState('');
  const [search, setSearch] = useState('');
  const [leaveTypeId, setLeaveTypeId] = useState('');
  const [status, setStatus] = useState('');
  /** The card that is pressed, and the finer filter it stands for. '' is All. */
  const [outcome, setOutcome] = useState<LeaveOutcome | ''>('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');

  const user = useCurrentUser();
  /*
   * Whose leave this page shows, which the server decides and this only names.
   *
   * `leave:read:any` is the whole organisation; anything less is the people the reader
   * oversees and themselves. The employee dropdown needs the workforce list, which a manager
   * may not hold, so they get the name search instead -- the same filter, typed rather than
   * picked.
   */
  const seesEveryone = can(user, 'leave:read:any');
  const canPickEmployee = can(user, 'user:list');
  /*
   * What is waiting on this reader, above the record it is about to join.
   *
   * Read from the queue endpoint rather than filtered out of the table, because the two
   * answer different questions: the table is "what has been asked for", scoped to who may
   * read it, and this is "what is waiting on you", scoped to who may decide it. A line
   * manager reads the table and has no queue at all -- the decision is HR's.
   */
  const decidesLeave = can(user, 'leave:approve');
  const queue = usePendingLeaveRequests(decidesLeave);
  const waiting = (queue.data ?? []).map(toTeamLeaveRequest);
  /** Requests in a team conflict, so the queue can flag them before anybody clicks Approve. */
  const conflicts = useTeamConflicts(decidesLeave);
  const inConflict = new Set(
    (conflicts.data ?? []).flatMap((group) => group.requests.map((entry) => entry.requestId)),
  );
  const employees = useEmployees({ pageSize: 100 }, canPickEmployee);
  const leaveTypes = useLeaveTypes();

  /*
   * The filters as the API takes them: empty strings become absent.
   *
   * An empty `userId` means "everybody" rather than "the employee whose id is the empty
   * string", and sending it would be a filter nobody matches. Memoised because it is the
   * query key, and a fresh object every render would refetch on every keystroke elsewhere.
   */
  const filters = useMemo<LeaveHistoryFilters>(
    () => ({
      page,
      pageSize: PAGE_SIZE,
      userId: userId || undefined,
      search: search.trim() || undefined,
      leaveTypeId: leaveTypeId || undefined,
      status: (status || undefined) as LeaveHistoryFilters['status'],
      outcome: outcome || undefined,
      from: from || undefined,
      to: to || undefined,
      others: true,
    }),
    [page, userId, search, leaveTypeId, status, outcome, from, to],
  );

  /*
   * The same filters the table is under, less the page and less the card itself.
   *
   * Without the page because a count is of the whole result, and re-counting on every page
   * turn would make the cards flicker through numbers that never changed. Without the
   * outcome because each card is counted as though it were the one pressed -- a row where
   * every card but the pressed one reads zero says nothing about where to go next.
   */
  const summaryFilters = useMemo<LeaveHistoryFilters>(
    () => ({
      userId: userId || undefined,
      search: search.trim() || undefined,
      leaveTypeId: leaveTypeId || undefined,
      from: from || undefined,
      to: to || undefined,
      others: true,
    }),
    [userId, search, leaveTypeId, from, to],
  );

  const summary = useLeaveSummary(summaryFilters);
  const history = useLeaveHistory(filters);
  const requests = (history.data?.items ?? []).map(toLeaveRequest);
  /*
   * Reading somebody else's leave retires the notifications about it -- the queue above and
   * the page of history below, and nothing the reader has not scrolled to.
   */
  useClearLeaveNotifications([
    ...waiting.map((request) => request.id),
    ...requests.map((request) => request.id),
  ]);
  const total = history.data?.total ?? 0;
  const pageCount = history.data?.totalPages ?? 1;

  /** Any filter changing puts the reader back on the first page of the new result. */
  function narrow(apply: () => void): void {
    apply();
    setPage(1);
  }

  const filtered = Boolean(userId || search || leaveTypeId || status || outcome || from || to);
  /** The page of rows under the day each was filed on. */
  const sections = groupByFilingDay(requests);

  return (
    <>
      <PageHeader
        title="Employee Leaves"
        description={
          seesEveryone
            ? 'Every leave request in the organisation, newest first -- including ones since withdrawn or cancelled. Narrow it by employee, type, date, or how it ended. Your own are under My Leaves.'
            : 'Leave requests from the people who report to you, newest first -- who asked, why, and when, including requests since withdrawn or cancelled. Narrow it by name, type, date, or how it ended. Your own are under My Leaves.'
        }
      />

      {/*
        What is waiting on a decision, before the record of everything already decided.
        Absent entirely when there is nothing waiting: a panel announcing that it has nothing
        to announce is a screenful between the reader and the filters below it.
      */}
      {/*
        Clashes first: a group of requests from one team on one date is a decision about the
        group, and taking the queue below one row at a time is how two people end up approved.
      */}
      {decidesLeave ? (
        <TeamConflictsCard
          onOpenRequest={(id) => {
            setOpenRequest(null);
            setParams((next) => {
              next.set('request', id);
              return next;
            });
          }}
        />
      ) : null}

      {waiting.length > 0 ? (
        <PendingLeaveCard
          requests={waiting}
          totalPending={waiting.length}
          conflictIds={inConflict}
        />
      ) : null}

      <Card className="flex flex-col gap-5 p-5 sm:p-6">
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-6">
          <Field label="Search by name">
            {(props) => (
              <Input
                {...props}
                type="search"
                placeholder="e.g. Mukta"
                value={search}
                onChange={(event) => {
                  narrow(() => setSearch(event.target.value));
                }}
              />
            )}
          </Field>

          {canPickEmployee ? (
            <Field label="Employee">
              {(props) => (
                <Select
                  {...props}
                  value={userId}
                  placeholder="Everyone"
                  options={(employees.data?.items ?? []).map((person) => ({
                    label: person.fullName,
                    value: person.id,
                  }))}
                  onChange={(event) => {
                    narrow(() => setUserId(event.target.value));
                  }}
                />
              )}
            </Field>
          ) : null}

          <Field label="Leave type">
            {(props) => (
              <Select
                {...props}
                value={leaveTypeId}
                placeholder="All types"
                options={(leaveTypes.data ?? []).map((type) => ({
                  label: type.name,
                  value: type.id,
                }))}
                onChange={(event) => {
                  narrow(() => setLeaveTypeId(event.target.value));
                }}
              />
            )}
          </Field>

          <Field label="Status">
            {(props) => (
              <Select
                {...props}
                value={status}
                placeholder="Any status"
                options={STATUSES}
                onChange={(event) => {
                  narrow(() => setStatus(event.target.value));
                }}
              />
            )}
          </Field>

          {/*
            A window the leave has to touch, not one it has to sit inside: a leave running
            from the 28th to the 3rd belongs to both months, and somebody asking about
            September means to see it.
          */}
          <Field label="From" hint="Leave that touches this window.">
            {(props) => (
              <Input
                {...props}
                type="date"
                value={from}
                max={to || undefined}
                onChange={(event) => {
                  narrow(() => setFrom(event.target.value));
                }}
              />
            )}
          </Field>

          <Field label="To">
            {(props) => (
              <Input
                {...props}
                type="date"
                value={to}
                min={from || undefined}
                onChange={(event) => {
                  narrow(() => setTo(event.target.value));
                }}
              />
            )}
          </Field>
        </div>

        {filtered ? (
          <div className="flex flex-wrap items-center gap-3">
            <Button
              variant="secondary"
              className="w-full rounded-lg sm:w-auto"
              onClick={() => {
                narrow(() => {
                  setUserId('');
                  setSearch('');
                  setLeaveTypeId('');
                  setStatus('');
                  setOutcome('');
                  setFrom('');
                  setTo('');
                });
              }}
            >
              Clear filters
            </Button>
          </div>
        ) : null}
      </Card>

      {/*
        What the filtered history is made of, and a way into each part of it. Above the table
        rather than inside it, because pressing one changes what the table holds.
      */}
      <LeaveOutcomeCards
        summary={summary.data}
        selected={outcome}
        onSelect={(next) => {
          narrow(() => {
            setOutcome(next);
          });
        }}
      />

      <Card className="flex flex-col gap-5 p-5 sm:p-6">
        <SectionHeading
          title={`${String(total)} ${total === 1 ? 'request' : 'requests'}`}
          description="Most recent leave first."
          action={
            /*
             * The whole of what the filters match, across every day and every page --
             * including the card that is pressed, which is why it takes `filters` whole.
             */
            <LeaveExportButton
              filters={filters}
              describes={outcome ? 'these leave requests' : 'the whole leave history'}
            />
          }
        />

        {history.isPending ? (
          <p role="status" className="py-10 text-center text-sm text-ink-400">
            Loading…
          </p>
        ) : requests.length === 0 ? (
          <EmptyState
            title="Nothing matches"
            description={
              filtered
                ? 'No leave request fits these filters. Widen the dates, or clear them.'
                : 'No leave has been requested yet.'
            }
          />
        ) : null}
      </Card>

      {/*
        One card per day, each holding the requests filed on it.

        A card is the page's unit of "one thing to read", and the days are separate things:
        what came in today is a different question from what came in last week, and a reader
        scanning for one of them should be able to stop at its edge rather than at a heading
        halfway down a panel. Within a card the table is a table of its own for the same
        reason a heading row would be wrong -- a `tr` that is not a row of data reads as an
        empty record -- and the page's own order, newest filed first, is what puts the cards
        in sequence.
      */}
      {sections.map((section) => (
        <Card key={section.label} className="flex flex-col gap-4 p-5 sm:p-6">
          {/*
            The day's own colour, on a span rather than through `className`, which the
            heading applies to its wrapper. The accessible name is still the day.
          */}
          <SectionHeading
            title={<span className={section.tone}>{section.label}</span>}
            description={`${String(section.requests.length)} ${section.requests.length === 1 ? 'request' : 'requests'}`}
            action={
              /*
               * This day, under everything else the page is narrowed by.
               *
               * The window is on when the request was filed, which is what the section is
               * grouped by, so the file holds the whole day rather than the rows that
               * happened to fit on this page -- and consecutive days never overlap, because
               * the window is half-open.
               */
              <LeaveExportButton
                filters={{
                  ...filters,
                  filedFrom: section.filedFrom ?? undefined,
                  filedTo: section.filedTo ?? undefined,
                }}
                describes={`leave filed ${section.label.toLowerCase()}`}
              />
            }
          />

          <DataTable
            label={`Leave filed ${section.label.toLowerCase()}`}
            minWidth={900}
            head={
              <TableHeadRow>
                <Th variant="caps">Employee</Th>
                <Th variant="caps">Leave Type</Th>
                <Th variant="caps">Dates</Th>
                <Th variant="caps">Days</Th>
                <Th variant="caps">Applied</Th>
                <Th variant="caps">Status</Th>
                <Th variant="caps">Details</Th>
              </TableHeadRow>
            }
          >
            {section.requests.map((request) => (
              <TableRow key={request.id}>
                {/*
                  The row's own hierarchy, in three weights of the same ink: the name is what
                  a reader scans for, the kind of leave is the same handful of words over and
                  over, and the rest sits between them.
                */}
                <Td label="Employee">
                  <strong className="font-semibold text-ink-900">{request.employeeName}</strong>
                </Td>
                <Td label="Leave type" className="text-ink-500">
                  {request.label}
                </Td>
                <Td label="Dates" className="whitespace-nowrap">
                  {request.startDate === request.endDate
                    ? formatLongDate(request.startDate)
                    : `${formatLongDate(request.startDate)} – ${formatLongDate(request.endDate)}`}
                </Td>
                <Td label="Days" className="font-semibold text-ink-900 tabular-nums">
                  {request.durationType === 'HALF_DAY'
                    ? describeDuration(request)
                    : request.durationDays}
                </Td>
                <Td label="Applied" className="text-ink-400">
                  {formatLongDate(request.appliedOn)}
                </Td>
                <Td label="Status">
                  <LeaveStatusBadge status={request.status} />
                </Td>
                <Td>
                  {/*
                    A button rather than a clickable row: a `tr` with an `onClick` cannot be
                    reached from the keyboard, and this is the same control My Leaves puts at
                    the end of its own rows.
                  */}
                  <IconButton
                    label={`View ${request.employeeName}'s ${request.label} request`}
                    onClick={() => {
                      setOpenRequest(request);
                    }}
                  >
                    <Icon src={eyeIcon} size={18} />
                  </IconButton>
                </Td>
              </TableRow>
            ))}
          </DataTable>
        </Card>
      ))}

      {/*
        The pages of the whole result, under the last day rather than inside it: it moves
        every card above it, not the one it happens to sit beneath.
      */}
      {sections.length > 0 ? (
        <Card className="p-5 sm:p-6">
          <TableFooter
            page={page}
            pageCount={pageCount}
            pageSize={PAGE_SIZE}
            total={total}
            onPageChange={setPage}
            variant="compact"
            className="px-0"
          />
        </Card>
      ) : null}

      {shown ? (
        <LeaveRequestDialog
          key={shown.id}
          request={shown}
          onClose={() => {
            setOpenRequest(null);

            // Closing the request also takes it out of the address, or a refresh reopens it.
            if (params.has('request')) {
              setParams((next) => {
                next.delete('request');
                return next;
              });
            }
          }}
        />
      ) : null}
    </>
  );
}
