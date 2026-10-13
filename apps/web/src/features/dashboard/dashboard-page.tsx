import { ROUTES } from '@/app/navigation';
import { ErrorState, LoadingState } from '@/components/ui/states';
import { useToast } from '@/components/ui/toast-context';
import {
  toLeaveBalance,
  toTeamLeaveRequest,
  toTodayStatus,
  toWorkforceMembers,
  toWorkingDay,
} from '@/data/adapters';
import {
  useAttendanceScore,
  useClockMutation,
  useEmployeeDashboard,
  useLeaveScore,
  useMyOnboarding,
  useTeamDashboard,
  useTodayOverview,
} from '@/data/queries';
import { AttendanceCurveCard } from '@/features/attendance-curve/attendance-curve-card';
import { can } from '@/features/auth/permissions';
import { useCurrentUser } from '@/features/auth/session-context';
import { WelcomeCard } from '@/features/onboarding/welcome-card';
import { ApiError } from '@/lib/api-client';
import { cn } from '@/lib/cn';

import { AnnouncementsCard } from './announcements-card';
import { CelebrationsCard } from './celebrations-card';
import { EventsCard } from './events-card';
import { GreetingHero } from './greeting-hero';
import { LateArrivalsCard } from './late-arrivals-card';
import { AttendanceScoreCard } from './attendance-score-card';
import { LeaveScoreCard } from './leave-score-card';
import { PendingLeaveCard } from '@/features/leaves/pending-leave-card';
import { TodayOverviewSection } from './today-overview-section';
import { QuickActions } from './quick-actions';
import { QuoteBanner } from './quote-banner';
import { TodayStatusCard } from './today-status-card';
import { WorkforceStatusCard } from './workforce-status-card';
import { WorkingDaysCard } from './working-days-card';

/**
 * The dashboard, as the Figma "Version 2.0" frame lays it out.
 *
 * Read top to bottom it goes: who you are and where today stands, the shortcuts, what needs
 * deciding, what the office is doing, a breath, and then the slower reading. That order is
 * the design's and it is worth keeping — the two things somebody signs in to do are check
 * their own clock and clear whatever is waiting on them, and both are above the fold.
 *
 * Two dashboards' worth of data, and only one of them for everybody. `/dashboard/me` serves
 * every role; `/dashboard/team` is fetched only when the caller can act on leave, because the
 * endpoint requires `leave:approve:team` and asking for it as an employee would be a
 * guaranteed 403 on every page load.
 */
export function DashboardPage(): React.JSX.Element {
  const user = useCurrentUser();
  /*
   * The pending applications belong to whoever decides on them.
   *
   * The report-scoped capability rather than the broad one, which is what brings a manager
   * here: `leave:approve` implies it, so HR and administrators are unaffected, and the
   * endpoint scopes the queue to whatever the caller may actually decide. Asking for the
   * broad one would have given a manager Team Operations in the sidebar and an empty
   * dashboard, which is the same queue in two places disagreeing about whether it exists.
   *
   * The late card is decided by the server instead, which sends `lateToday` only to somebody
   * who may see it.
   */
  const manager = can(user, 'leave:approve:reports');
  /*
   * The four summary cards, for whoever may read everybody's attendance.
   *
   * A different question from `manager`, and a narrower group: deciding leave is not the same
   * capability as seeing every colleague's arrival time, and a team lead holds the first
   * without the second. Asked here so the request is not sent at all by somebody the server
   * would refuse.
   */
  const seesWorkforceAttendance = can(user, 'attendance:read:any');
  const overview = useTodayOverview(seesWorkforceAttendance);
  /*
   * The administrator's dashboard is a management view, laid out for that.
   *
   * Decided by the role rather than a capability, which is the exception to the rule here and
   * a deliberate one: this is a choice about layout, not about access. Nothing below is hidden
   * for security -- every panel is still guarded by its own capability and by the server. An
   * administrator's dashboard leads with the shortcuts, including the two score lists, and
   * drops what Today's overview already covers: their own score cards (the lists are what an
   * administrator reads), Late Today (the overview's Late tile opens the same list), and the
   * last five working days.
   */
  const isAdministrator = user.role === 'admin';
  /*
   * Everybody's own score, including HR's -- but not an administrator's, whose dashboard
   * shows the everyone-lists instead, so the two requests are not sent at all.
   *
   * Shown to everybody else because it is a summary of your own record: a figure somebody is
   * measured by that they cannot see is a figure they cannot act on, and the value of a
   * monthly score is that it can still be changed while the month is running.
   */
  const myScore = useAttendanceScore(undefined, undefined, !isAdministrator);
  const myLeaveScore = useLeaveScore(undefined, undefined, !isAdministrator);
  // Everybody's leave belongs to whoever may read everybody's leave, which is HR and the
  // administrators -- a different capability from the attendance one, and asked separately.
  const seesEveryonesLeave = can(user, 'leave:read:any');
  const { data, error, isPending } = useEmployeeDashboard();
  /*
   * A new joiner's checklist, which takes over the dashboard until it is done.
   *
   * Never waited on: everybody who was here before onboarding existed has none, and a slow
   * or failed answer falls through to the ordinary dashboard rather than holding it.
   */
  const myOnboarding = useMyOnboarding();
  const welcoming =
    myOnboarding.data?.onboarding?.status === 'IN_PROGRESS' ? myOnboarding.data.onboarding : null;
  const team = useTeamDashboard(manager);
  const clock = useClockMutation();
  const toast = useToast();

  /**
   * Clocking in or out, with the result stated.
   *
   * The card redraws on success, but the change is a time appearing in a field somebody is
   * not necessarily looking at — and on a phone the button and the field are not on screen
   * together. Saying it outright is the difference between "did that register?" and knowing.
   */
  function clockFor(direction: 'in' | 'out'): void {
    clock.mutate(direction, {
      onError: (error) => {
        toast.error(direction === 'in' ? 'Could not clock in' : 'Could not clock out', {
          description:
            error instanceof ApiError ? error.message : 'Please check your connection and retry.',
        });
      },
      onSuccess: () => {
        toast.success(direction === 'in' ? 'Clocked in' : 'Clocked out', {
          description:
            direction === 'in'
              ? 'Your arrival has been recorded against today.'
              : 'Your hours for today have been totalled.',
        });
      },
    });
  }

  if (isPending) {
    return <LoadingState cards={2} />;
  }

  if (error || !data) {
    return (
      <ErrorState
        title="Could not load your dashboard"
        description="The server did not answer. Refreshing usually fixes it; if it persists, your session may have expired."
      />
    );
  }

  const status = toTodayStatus(data.today);
  const balances = data.balances.map(toLeaveBalance);
  const members = toWorkforceMembers(data.workforce);
  const workingDays = data.lastWorkingDays.map(toWorkingDay);

  /*
   * Late Today is HR's and the administrators' panel, and the server decides that.
   *
   * `lateToday` is null for everybody else — not an empty list, which would mean the office
   * was punctual — so there is nothing here to hide and nothing to hide it from. An employee
   * sees their own arrival on their own card instead, where being late is a fact about them
   * rather than a list of colleagues.
   */
  const lateToday = data.lateToday;
  const pendingRequests = (team.data?.pendingLeaveRequests ?? []).map(toTeamLeaveRequest);

  /*
   * The row under the shortcuts, and which of its three panels apply.
   *
   * The board only when Today's overview is not shown (it is the same roster with less on
   * it). Late Today and the working days never for an administrator. For every other role
   * these are exactly the conditions the row always had.
   */
  const showBoard = !overview.data;
  const showLate = !isAdministrator && lateToday !== null;
  const showWorkingDays = !isAdministrator;
  const rowPanels = [showBoard, showLate, showWorkingDays].filter(Boolean).length;

  /*
   * The hero takes the room it is given and Today's Status keeps a fixed column, which is
   * the design's own split. Below `xl` they stack rather than shrinking: the status card
   * carries two rows each holding an icon, a label, a time and a control, and there is no
   * width between "half of 1100" and "all of 700" where that reads well.
   */
  const personalRow = (
    <div className="grid gap-4 sm:gap-6 xl:grid-cols-[minmax(0,1fr)_420px]">
      <GreetingHero user={user} status={status} balances={balances} />
      <TodayStatusCard
        status={status}
        onCheckIn={() => {
          clockFor('in');
        }}
        onCheckOut={() => {
          clockFor('out');
        }}
      />
    </div>
  );

  /*
   * The welcome dashboard: who they report to, what they do, and what is left -- in place
   * of the everyday panels, which return by themselves once the last item is done. Their own
   * clock stays above it, since a new joiner clocks in like everybody else, and so does the
   * office news.
   */
  if (welcoming) {
    return (
      <>
        {personalRow}
        <WelcomeCard onboarding={welcoming} />
        <div className="grid gap-4 sm:gap-6 xl:grid-cols-2">
          <CelebrationsCard />
          <EventsCard />
          <AnnouncementsCard className="xl:col-span-2" />
        </div>
      </>
    );
  }

  return (
    <>
      {personalRow}

      {/* An administrator's shortcuts lead, with the two score lists among them. */}
      {isAdministrator ? <QuickActions user={user} withScores /> : null}

      {/*
        Today across the workforce, directly under the personal card and above everything else.

        First among the management panels because it is the question an administrator opens
        the dashboard to answer -- who is in, who is away, who is missing -- and anything it
        sits below is something they have to scroll past to find out.
      */}
      {overview.data ? <TodayOverviewSection overview={overview.data} /> : null}

      {/*
        The attendance curve, then the two monthly scores.

        Mobile first: one column, curve on top, because it is the fuller answer to "how is my
        attendance going" and the scores are its summary. On a tablet the curve takes the
        width and the two scores sit side by side beneath it; on a wide screen the curve
        takes the left half and the scores stack in the right. Either score renders alone
        while the other is still loading rather than holding the row.
      */}
      <div className="grid gap-4 sm:gap-6 md:grid-cols-2">
        <AttendanceCurveCard className="md:col-span-2 xl:col-span-1 xl:row-span-2" />
        {myScore.data ? (
          <AttendanceScoreCard score={myScore.data} seesEveryone={seesWorkforceAttendance} />
        ) : null}
        {myLeaveScore.data ? (
          <LeaveScoreCard score={myLeaveScore.data} seesEveryone={seesEveryonesLeave} />
        ) : null}
      </div>

      {isAdministrator ? null : <QuickActions user={user} />}

      {/*
        What is waiting on a decision, directly under the shortcuts.

        Only for the people who can decide, and placed here rather than further down for the
        reason the panel exists at all: an application nobody sees until they think to open
        Team Operations is an employee waiting a day longer than they needed to.

        Absent entirely when the queue is empty, rather than rendering a card that says so. An
        empty panel on a dashboard is a standing announcement that there is nothing to
        announce -- it costs a screenful above the fold every day to say what its own absence
        already says. Team Operations keeps its empty state, because somebody who navigates
        there deliberately has asked the question and deserves an answer.
      */}
      {manager && pendingRequests.length > 0 ? (
        <PendingLeaveCard
          limit={2}
          seeAllHref={ROUTES.leaveHistory}
          requests={pendingRequests}
          totalPending={team.data?.metrics.pendingLeaves ?? pendingRequests.length}
        />
      ) : null}

      {/*
        Three panels for a manager, two for everybody else, and the grid says which without a
        second layout: `xl:grid-cols-3` only ever has three children to place because Late
        Today is not rendered at all for an employee. An administrator whose overview loaded
        has none of the three, so the row is not rendered at all.
      */}
      {rowPanels > 0 ? (
        <div
          className={cn(
            'stagger grid gap-4 sm:gap-6 md:grid-cols-2',
            showLate ? 'xl:grid-cols-3' : 'xl:grid-cols-2',
          )}
        >
          {/*
            The board, for everybody who does not get Team Today.

            Hidden whenever Team Today is shown, precisely because it is the same roster with
            more on it: two lists of the same colleagues on one screen make the reader work out
            which is authoritative, and the answer would be "the one that also says who is
            missing".
          */}
          {showBoard ? (
            <WorkforceStatusCard
              members={members}
              presentCount={data.workforce.presentCount}
              onLeaveCount={data.workforce.onLeaveCount}
            />
          ) : null}
          {showLate && lateToday ? <LateArrivalsCard lateToday={lateToday} /> : null}
          {/*
            Last on a manager's row and second on an employee's, which is where the design puts
            it either way: it is the only panel here about the reader rather than the office.
            On a two-column grid with three cards it drops to a full-width row of its own, so
            the table gets the width it wants.
          */}
          {showWorkingDays ? (
            <WorkingDaysCard
              days={workingDays}
              className={cn(showLate && 'md:col-span-2 xl:col-span-1')}
            />
          ) : null}
        </div>
      ) : null}

      {/* Absent rather than a stand-in line, when the organisation has configured none. */}
      {data.quote ? <QuoteBanner quote={data.quote} /> : null}

      {/*
        Celebrations and events side by side, announcements across the full width below:
        the two short lists pair naturally, and the announcements are the one panel whose
        rows are text worth giving room to.
      */}
      <div className="grid gap-4 sm:gap-6 xl:grid-cols-2">
        <CelebrationsCard />
        <EventsCard />
        <AnnouncementsCard className="xl:col-span-2" />
      </div>
    </>
  );
}
