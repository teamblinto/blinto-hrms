import { useState } from 'react';
import { useNavigate } from 'react-router-dom';

import calendarBlue from '@/assets/icons/calendar-blue.svg';
import calendarIcon from '@/assets/icons/calendar.svg';
import downloadIcon from '@/assets/icons/download.svg';
import megaphoneIcon from '@/assets/icons/megaphone.svg';
import userIcon from '@/assets/icons/user.svg';
import usersIcon from '@/assets/icons/users.svg';
import { ROUTES } from '@/app/navigation';
import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Icon } from '@/components/ui/icon';
import { useToast } from '@/components/ui/toast-context';
import { StatCard } from '@/components/ui/stat-card';
import { DataTable, TableHeadRow, TableRow, Td, Th } from '@/components/ui/table';
import { PageHeader, SectionHeading } from '@/components/ui/page-header';
import { EmptyState } from '@/components/ui/states';
import { exportsApi } from '@/data/api';
import { toTeamLeaveRequest, toWorkforceMembers } from '@/data/adapters';
// Events remain fixtures: the calendar module is not part of this release.
import { useReviewLeaveRequest, useTeamDashboard, useUpcomingEvents } from '@/data/queries';
import { ApiError } from '@/lib/api-client';
import { BroadcastDialog } from '@/features/announcements/broadcast-dialog';
import { CreateEventDialog } from '@/features/calendar/create-event-dialog';
import { WorkforceStatusCard } from '@/features/dashboard/workforce-status-card';
import { useClearSection } from '@/features/notifications/use-clear-section';
import { formatShortDate } from '@/lib/format';
import { useExport } from '@/lib/use-export';

import { LateReportCard } from './late-report-card';
import { OverseenLeaveCard } from './overseen-leave-card';
import { RejectLeaveDialog } from './reject-leave-dialog';
import { UpcomingEventsCard } from './upcoming-events-card';

/**
 * The first of this month through today.
 *
 * Month-to-date rather than a whole month because the useful export is almost always "how
 * are we doing so far"; a finished month is a special case of the same thing, exported on
 * the first.
 */
function monthToDate(): { from: string; to: string } {
  const now = new Date();
  const iso = (date: Date): string => date.toISOString().slice(0, 10);

  return { from: iso(new Date(now.getFullYear(), now.getMonth(), 1)), to: iso(now) };
}

export function TeamOperationsPage(): React.JSX.Element {
  // The approval queue is the whole point of this page, so opening it retires the count that
  // sent you here. Shared with the Leaves item, which carries the same category -- see the
  // note on `useClearSection`.
  useClearSection('LEAVE');

  const navigate = useNavigate();
  const [broadcastOpen, setBroadcastOpen] = useState(false);
  const [eventOpen, setEventOpen] = useState(false);
  const csv = useExport();
  const toast = useToast();
  const [reviewError, setReviewError] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState<string | null>(null);

  const { data, isPending } = useTeamDashboard();
  const upcomingEvents = useUpcomingEvents(3);
  const review = useReviewLeaveRequest();

  const metrics = data?.metrics ?? { headCount: 0, presentToday: 0, pendingLeaves: 0 };
  const requests = (data?.pendingLeaveRequests ?? []).map(toTeamLeaveRequest);
  const members = data ? toWorkforceMembers(data.workforce) : [];

  function decide(id: string, decision: 'approve' | 'reject', comment?: string): void {
    setReviewError(null);

    // Captured before the mutation: a successful decision removes the row from the queue, so
    // by the time the callback runs there is nothing left to read the name from.
    const row = requests.find((request) => request.id === id);
    const name = row?.employee.name ?? 'the employee';
    /*
     * Which of the two things in this queue is being decided.
     *
     * Read from the row rather than passed in by the button, because approving means
     * opposite things for each -- granting the leave, or undoing it -- and a button that
     * had to remember which would eventually forget.
     */
    const cancellation = row?.isCancellation ?? false;

    review.mutate(
      { id, decision, cancellation, ...(comment === undefined ? {} : { comment }) },
      {
        onSuccess: () => {
          // The row disappears on success, which on its own is indistinguishable from a
          // filter changing. The toast is what says a decision was actually recorded, and
          // names who it was about.
          toast.success(
            cancellation
              ? decision === 'approve'
                ? 'Leave cancelled'
                : 'Cancellation declined'
              : decision === 'approve'
                ? 'Leave approved'
                : 'Leave declined',
            {
              description: cancellation
                ? decision === 'approve'
                  ? `${name} has been notified and the days are back on their balance.`
                  : `${name} has been notified that the leave still stands, with the reason you gave.`
                : decision === 'approve'
                  ? `${name} has been notified and the days are deducted from their balance.`
                  : `${name} has been notified, with the reason you gave.`,
            },
          );
        },
        onError: (error) => {
          // A request another reviewer has already handled comes back as a conflict;
          // saying so is more useful than the row silently staying put.
          const message =
            error instanceof ApiError ? error.message : 'Could not record that decision.';
          setReviewError(message);
          toast.error('That decision was not recorded', { description: message });
        },
        onSettled: () => {
          setRejecting(null);
        },
      },
    );
  }

  return (
    <>
      <PageHeader
        title="Team Operations"
        description="Real-time pulse of your team."
        actions={
          <>
            {/* The whole organisation, this month to date -- the range HR reconciles against. */}
            <Button
              variant="secondary"
              className="rounded-lg"
              disabled={csv.isPending}
              onClick={() => {
                const range = monthToDate();
                csv.run(() => exportsApi.attendance(range.from, range.to));
              }}
              leadingIcon={<Icon src={downloadIcon} size={16} />}
            >
              {csv.isPending ? 'Preparing…' : 'Export Attendance'}
            </Button>
            <Button
              variant="secondary"
              className="rounded-lg"
              onClick={() => setBroadcastOpen(true)}
              leadingIcon={<Icon src={megaphoneIcon} size={16} />}
            >
              Broadcast Announcement
            </Button>
            <Button
              className="rounded-lg"
              onClick={() => setEventOpen(true)}
              leadingIcon={<Icon src={calendarIcon} size={16} className="brightness-0 invert" />}
            >
              Schedule Team Event
            </Button>
          </>
        }
      />

      {csv.error ? (
        <p role="alert" className="text-base text-danger-500">
          {csv.error}
        </p>
      ) : null}

      <div className="stagger grid gap-4 sm:grid-cols-2 sm:gap-6 lg:grid-cols-3 lg:gap-8">
        <StatCard
          label="Total head count"
          value={metrics.headCount}
          icon={<Icon src={usersIcon} size={32} className="h-4 w-8" />}
        />
        <StatCard
          label="Present today"
          value={metrics.presentToday}
          icon={<Icon src={userIcon} size={28} />}
        />
        <StatCard
          label="Pending leaves"
          value={String(metrics.pendingLeaves).padStart(2, '0')}
          valueClassName="text-warning-600"
          icon={<Icon src={calendarBlue} size={28} />}
        />
      </div>

      <Card className="overflow-hidden">
        <SectionHeading
          className="px-6 pt-6"
          title="Leave Requests"
          description="Waiting on a decision, emergencies first."
          action={
            <button
              type="button"
              onClick={() => void navigate(ROUTES.leaves)}
              className="rounded-lg px-2 py-1 text-sm font-semibold text-brand-500 transition-colors duration-150 hover:bg-brand-50 hover:text-brand-600"
            >
              View all
            </button>
          }
        />

        <DataTable
          label="Pending team leave requests"
          minWidth={980}
          className="mt-4"
          head={
            <TableHeadRow>
              <Th className="pl-6 text-lg">Employee</Th>
              <Th className="text-lg">Leave Type</Th>
              <Th className="text-lg">Leave Reason</Th>
              <Th className="text-lg">Duration</Th>
              <Th className="pr-6 text-lg">Action</Th>
            </TableHeadRow>
          }
        >
          {requests.map((request) => (
            <TableRow key={request.id}>
              <Td label="Employee" className="pl-6">
                <button
                  type="button"
                  // The person, not the request: this opens their record. The decision
                  // itself is taken with the buttons in this row.
                  onClick={() => void navigate(`/workforce/${request.employee.id}`)}
                  className="flex items-center gap-3 rounded text-left hover:underline"
                >
                  <Avatar name={request.employee.name} src={request.employee.avatarUrl} size={32} />
                  <span className="min-w-0">
                    <span className="block text-sm font-bold text-ink-800">
                      {request.employee.name}
                    </span>
                    <span className="block text-xs text-ink-400">{request.employee.title}</span>
                  </span>
                </button>
              </Td>
              <Td label="Leave type" className="text-ink-500">
                {request.label}
              </Td>
              <Td label="Reason" className="text-ink-500">
                {/*
                  For a cancellation, the reason that matters is why they want it undone --
                  the original reason for the leave is no longer the question being asked.
                */}
                {request.isCancellation ? (
                  <>
                    <span className="block text-xs font-bold tracking-wide text-warning-600 uppercase">
                      Wants to cancel
                    </span>
                    <span className="block">
                      {request.cancellationReason ?? 'No reason given.'}
                    </span>
                  </>
                ) : (
                  request.reason
                )}
              </Td>
              <Td label="Duration">
                <span className="block text-ink-800">{`${request.durationDays} Days`}</span>
                <span className="block text-sm text-ink-400">
                  {`${formatShortDate(request.startDate)} - ${formatShortDate(request.endDate)}`}
                </span>
              </Td>
              <Td className="pr-6">
                <span className="flex flex-wrap items-center gap-3">
                  {/*
                    Named for what the click does, not for which endpoint it hits. "Approve"
                    over a cancellation reads as approving the leave, which is the opposite
                    of what it would do.
                  */}
                  <Button
                    variant="secondary"
                    size="sm"
                    className="min-w-[98px]"
                    disabled={review.isPending}
                    onClick={() => setRejecting(request.id)}
                  >
                    {request.isCancellation ? 'Keep leave' : 'Decline'}
                  </Button>
                  <Button
                    size="sm"
                    className="min-w-[98px]"
                    disabled={review.isPending}
                    onClick={() => decide(request.id, 'approve')}
                  >
                    {request.isCancellation ? 'Cancel leave' : 'Approve'}
                  </Button>
                </span>
              </Td>
            </TableRow>
          ))}
        </DataTable>

        {reviewError ? (
          <p role="alert" className="px-6 pb-4 text-sm text-danger-500">
            {reviewError}
          </p>
        ) : null}

        {!isPending && requests.length === 0 ? (
          <EmptyState
            title="Nothing waiting on you"
            description="Leave requests appear here the moment somebody submits one."
          />
        ) : null}
      </Card>

      {/*
        Directly under the queue, because it is the other half of it: what needed deciding
        above, what was decided -- by a person or by the policy -- and now needs overseeing
        here. The handover lives in this table, which is why it cannot be further down.
      */}
      <OverseenLeaveCard />

      {/*
        Below both: a monthly report is something somebody comes looking for. It carries its
        own card, so it is not nested inside the panel beneath it.
      */}
      <LateReportCard />

      <div className="grid gap-5 sm:gap-6 xl:grid-cols-2 xl:gap-8">
        <WorkforceStatusCard
          members={members}
          presentCount={data?.workforce.presentCount ?? 0}
          onLeaveCount={data?.workforce.onLeaveCount ?? 0}
        />
        <UpcomingEventsCard
          events={upcomingEvents.data ?? []}
          onViewCalendar={() => void navigate(ROUTES.calendar)}
        />
      </div>

      {/* The API requires a reason on rejection, so the dialog collects one first. */}
      <RejectLeaveDialog
        open={rejecting !== null}
        mode={
          requests.find((request) => request.id === rejecting)?.isCancellation
            ? 'cancellation'
            : 'request'
        }
        onClose={() => setRejecting(null)}
        onConfirm={(comment) => {
          if (rejecting) {
            decide(rejecting, 'reject', comment);
          }
        }}
      />

      <BroadcastDialog open={broadcastOpen} onClose={() => setBroadcastOpen(false)} />

      {/* Both dialogs persist through the API and invalidate their own queries, so this
          screen no longer tracks what was created. */}
      {eventOpen ? <CreateEventDialog open onClose={() => setEventOpen(false)} /> : null}
    </>
  );
}
