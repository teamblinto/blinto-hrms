import { useCallback, useMemo, useState } from 'react';
import { generatePath, useNavigate, useParams, useSearchParams } from 'react-router-dom';

import { ROUTES } from '@/app/navigation';
import { Avatar } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Breadcrumbs } from '@/components/ui/breadcrumbs';
import { Card } from '@/components/ui/card';
import { EnumBadge } from '@/components/ui/enum-badge';
import { PageHeader, SectionHeading } from '@/components/ui/page-header';
import { ProgressBar } from '@/components/ui/progress-bar';
import { DataTable, TableHeadRow, TableRow, Td, Th } from '@/components/ui/table';
import { EmptyState } from '@/components/ui/states';
import { toLeaveBalance, toLeaveRequest, toWorkingDay } from '@/data/adapters';
import {
  useEmployee,
  useEmployeeAttendance,
  useEmployeeBalances,
  useMyLeaveRequests,
} from '@/data/queries';
import { formatInstantDateTime, formatMediumDate } from '@/lib/format';
import { humanizeEnum } from '@/lib/labels';

import { can } from '@/features/auth/permissions';
import { useCurrentUser } from '@/features/auth/session-context';
import { OnboardingCard } from '@/features/onboarding/onboarding-card';
import { ONBOARDING_SETUP_PARAM } from '@/features/onboarding/setup-path';

import { AccountAccessCard } from './account-access-card';
import { ManagerSection } from './manager-card';
import { EditEmploymentDialog } from './edit-employment-dialog';
import { LeaveAllocationDialog } from './leave-allocation-dialog';
import { OpeningBalanceDialog } from './opening-balance-dialog';

/** The last 30 days, which is the window the attendance panel opens on. */
function recentRange(): { from: string; to: string } {
  const iso = (date: Date): string => date.toISOString().slice(0, 10);
  const today = new Date();
  const start = new Date(today);
  start.setDate(start.getDate() - 29);

  return { from: iso(start), to: iso(today) };
}

/**
 * One employee's record, for HR and administrators.
 *
 * Replaces a page that ran entirely on fixtures: it read a hard-coded leave case, ignored the
 * id in the URL, and its Approve and Reject buttons only set local state, so a decision made
 * here was never sent anywhere. Everything below comes from the API for the employee named in
 * the route.
 *
 * Four independent queries rather than one aggregate, and that matters for what the page does
 * when something is refused: attendance history needs a capability the others do not, so a
 * caller lacking it still gets the profile, the balances and the leave history instead of an
 * empty screen.
 */
export function EmployeeDetailsPage(): React.JSX.Element {
  const { userId = '' } = useParams();
  // Computed once per mount: a range that shifted mid-render would refetch on every
  // keystroke elsewhere on the page, and "the last 30 days" only has to be right on arrival.
  const range = useMemo(() => recentRange(), []);
  const [editing, setEditing] = useState(false);
  /** The administrator-only editor for leave taken before this system existed. */
  const [recordingTaken, setRecordingTaken] = useState(false);
  /** And the one for the allowance itself, which is a different question entirely. */
  const [settingAllowance, setSettingAllowance] = useState(false);
  const user = useCurrentUser();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  // Set by approving or adding somebody: open the onboarding wizard once, then drop the flag
  // so a reload or the back button does not open it again.
  const setupRequested = searchParams.get(ONBOARDING_SETUP_PARAM) === 'setup';
  const clearSetupRequest = useCallback(() => {
    setSearchParams(
      (current) => {
        const next = new URLSearchParams(current);
        next.delete(ONBOARDING_SETUP_PARAM);
        return next;
      },
      { replace: true },
    );
  }, [setSearchParams]);
  const canSetAllowance = can(user, 'leave:set:allocation');
  const canRecordTaken = can(user, 'leave:set:opening-balance');
  const canEditDetails = can(user, 'user:update:any');
  // Naming somebody's manager hands out an approval queue, so it is its own capability
  // rather than part of editing their details.
  const canSetManager = can(user, 'user:manage:manager');
  // Never for yourself: the server refuses it, and the editor would show a page of switches
  // with nothing to press.
  const canSetPermissions = can(user, 'permission:manage') && user.id !== userId;

  const employee = useEmployee(userId);
  const balances = useEmployeeBalances(userId);
  const attendance = useEmployeeAttendance(userId, range.from, range.to);
  const leave = useMyLeaveRequests(userId, 1, 10);

  if (employee.isPending) {
    return (
      <p role="status" className="py-16 text-center text-sm text-ink-400">
        Loading…
      </p>
    );
  }

  if (!employee.data) {
    return (
      <>
        <Breadcrumbs items={[{ label: 'Workforce', to: ROUTES.workforce }, { label: 'Details' }]} />
        <EmptyState
          title="Employee not found"
          description="This person may have been removed, or the link may be wrong."
        />
      </>
    );
  }

  const person = employee.data;
  const days = (attendance.data ?? []).map(toWorkingDay);
  const requests = (leave.data?.items ?? []).map(toLeaveRequest);
  const allocations = (balances.data ?? []).map(toLeaveBalance);

  return (
    <>
      <Breadcrumbs
        items={[{ label: 'Workforce', to: ROUTES.workforce }, { label: person.fullName }]}
      />

      <PageHeader
        title={person.fullName}
        description={person.designation ?? 'No job title set'}
        actions={
          <div className="flex flex-wrap gap-2">
            {canSetPermissions ? (
              <Button
                variant="secondary"
                onClick={() => void navigate(generatePath(ROUTES.permissionsFor, { userId }))}
              >
                Permissions
              </Button>
            ) : null}
            {canEditDetails ? <Button onClick={() => setEditing(true)}>Edit details</Button> : null}
          </div>
        }
      />

      {editing ? <EditEmploymentDialog person={person} onClose={() => setEditing(false)} /> : null}

      {settingAllowance ? (
        <LeaveAllocationDialog
          person={person}
          onClose={() => {
            setSettingAllowance(false);
          }}
        />
      ) : null}

      {recordingTaken ? (
        <OpeningBalanceDialog
          person={person}
          onClose={() => {
            setRecordingTaken(false);
          }}
        />
      ) : null}

      <Card className="p-5 sm:p-6">
        <div className="flex flex-col gap-6 sm:flex-row sm:items-start">
          <div className="flex items-center gap-4">
            <Avatar name={person.fullName} src={person.avatarUrl ?? undefined} size={64} />
            <div className="min-w-0">
              <p className="font-display text-lg font-bold tracking-tight text-ink-900">
                {person.fullName}
              </p>
              <p className="text-sm text-ink-500">{person.email}</p>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <EnumBadge value={person.role} />
                <Badge tone={person.status === 'ACTIVE' ? 'success' : 'neutral'}>
                  {humanizeEnum(person.status)}
                </Badge>
              </div>
            </div>
          </div>

          <dl className="grid flex-1 gap-x-8 gap-y-4 border-t border-line-200 pt-5 sm:grid-cols-2 sm:border-t-0 sm:border-l sm:border-line-300 sm:pt-0 sm:pl-6">
            <Fact label="Employee ID" value={person.employeeId ?? '—'} />
            <Fact label="Department" value={person.department ?? '—'} />
            {/*
              Who signs off their leave.

              "HR" is stated rather than left blank: it is a real answer, and the one that
              applies to anybody with no manager named. Somebody who is their own manager is
              said so outright, since a name matching their own would otherwise read as a bug.
            */}
            <Fact label="Leave approved by" value={approverLabel(person)} />
            <Fact label="Phone" value={person.phone ?? '—'} />
            <Fact
              label="Joined"
              value={person.joinedOn ? formatMediumDate(person.joinedOn) : '—'}
            />
            {/*
              The employment type, and what it decides.

              Neither of these was on the page, and the second is the one HR checks: annual
              leave is counted in office working days from it, so recording a probation that
              ended two years ago is only trustworthy if the resulting date can be read back.
              Without it, the difference between "counts from the joining date" and "counts
              from the end of probation" -- a year of entitlement -- was invisible.
            */}
            <Fact
              label="Employment type"
              value={
                person.employeeTypeName
                  ? person.employmentDurationMonths
                    ? `${person.employeeTypeName} · ${String(person.employmentDurationMonths)} months`
                    : person.employeeTypeName
                  : '—'
              }
            />
            <Fact
              label="Annual leave from"
              value={
                person.annualLeaveEligibleFrom
                  ? formatMediumDate(person.annualLeaveEligibleFrom)
                  : // No date at all is not a missing value: an internship earns no annual
                    // leave, and saying so is the answer.
                    'Earns none'
              }
            />
            <Fact
              label="Sign-in methods"
              value={
                [person.hasGoogle ? 'Google' : null, person.hasPassword ? 'Password' : null]
                  .filter(Boolean)
                  .join(', ') || '—'
              }
            />
            <Fact
              label="Last signed in"
              // An instant, not a date: it was being passed to the date-only formatter and
              // rendering the literal string "Invalid Date" on every employee page.
              value={person.lastLoginAt ? formatInstantDateTime(person.lastLoginAt) : 'Never'}
            />
          </dl>
        </div>
      </Card>

      {canSetManager ? <ManagerSection person={person} /> : null}

      {/*
        The new joiner's checklist. Shown to whoever may read anybody's record -- the card hides
        itself while it loads -- and editable by whoever may edit one.
      */}
      {can(user, 'user:read:any') ? (
        <OnboardingCard
          person={person}
          canEdit={canEditDetails}
          startOpen={setupRequested}
          onStartOpenHandled={clearSetupRequest}
        />
      ) : null}

      <AccountAccessCard person={person} />

      <div className="grid gap-5 sm:gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,340px)] xl:gap-8">
        <Card className="overflow-hidden">
          <SectionHeading
            className="px-5 pt-5 sm:px-6 sm:pt-6"
            title="Attendance"
            description={`Last 30 days, ${formatMediumDate(range.from)} to ${formatMediumDate(range.to)}.`}
          />

          {attendance.isError ? (
            // The one query on this page that can be refused on its own. Said plainly rather
            // than shown as an empty table, which would read as "this person never came in".
            <p className="px-5 py-8 text-center text-sm text-ink-400 sm:px-6">
              You do not have access to this person&rsquo;s attendance history.
            </p>
          ) : attendance.isPending ? (
            <p role="status" className="px-6 py-8 text-center text-sm text-ink-400">
              Loading…
            </p>
          ) : days.length === 0 ? (
            <EmptyState
              title="No attendance recorded"
              description="Nothing has been logged for this person in the last 30 days."
            />
          ) : (
            <DataTable
              label={`Attendance for ${person.fullName}`}
              minWidth={640}
              className="mt-4"
              head={
                <TableHeadRow>
                  <Th className="pl-5 sm:pl-6">Date</Th>
                  <Th>Clock in</Th>
                  <Th>Clock out</Th>
                  <Th className="pr-5 sm:pr-6">Status</Th>
                </TableHeadRow>
              }
            >
              {days.map((day) => (
                <TableRow key={day.isoDate}>
                  <Td label="Date" className="pl-5 sm:pl-6">
                    <span className="block text-sm font-semibold text-ink-800">{day.weekday}</span>
                    <span className="block text-xs text-ink-400">{day.dateLabel}</span>
                  </Td>
                  <Td label="Clock in" className="tabular-nums text-ink-700">
                    {day.clockIn}
                  </Td>
                  <Td label="Clock out" className="tabular-nums text-ink-700">
                    {day.clockOut}
                  </Td>
                  <Td label="Status" className="pr-5 sm:pr-6">
                    <EnumBadge value={day.status} />
                  </Td>
                </TableRow>
              ))}
            </DataTable>
          )}
        </Card>

        <div className="flex flex-col gap-5 sm:gap-6 xl:gap-8">
          <Card className="p-5 sm:p-6">
            <SectionHeading
              title="Leave Balances"
              description="The current leave year. An earned type shows how far through the next day this person is."
              action={
                /*
                 * The "override entitlements" switch, and the server agrees: each button is
                 * behind its own capability, so somebody without them would see two buttons
                 * that fail.
                 *
                 * Two different questions, which is why they are two buttons rather than one
                 * screen. "Set allowance" replaces what this person is entitled to -- a fact
                 * about their employment, which stops following the leave type. "Already
                 * taken" records days they had off before this system existed -- a claim about
                 * the past that nothing here can check. Neither is the entitlement adjustment
                 * HR already has, which corrects a figure by a few days and leaves it
                 * following the default.
                 */
                canSetAllowance || canRecordTaken ? (
                  <>
                    {canSetAllowance ? (
                      <Button
                        variant="secondary"
                        className="rounded-lg"
                        onClick={() => {
                          setSettingAllowance(true);
                        }}
                      >
                        Set allowance
                      </Button>
                    ) : null}
                    {canRecordTaken ? (
                      <Button
                        variant="secondary"
                        className="rounded-lg"
                        onClick={() => {
                          setRecordingTaken(true);
                        }}
                      >
                        Already taken
                      </Button>
                    ) : null}
                  </>
                ) : undefined
              }
            />

            {balances.isPending ? (
              <p role="status" className="py-6 text-center text-sm text-ink-400">
                Loading…
              </p>
            ) : allocations.length === 0 ? (
              <p className="py-6 text-center text-sm text-ink-400">
                No allocations yet. HR sets leave types up in Settings.
              </p>
            ) : (
              <ul className="mt-4 flex flex-col gap-4">
                {allocations.map((balance) => (
                  <li key={balance.kind} className="flex flex-col gap-1.5">
                    <div className="flex items-baseline justify-between gap-3">
                      <span className="text-sm text-ink-700">{balance.label}</span>
                      <span className="text-sm whitespace-nowrap tabular-nums">
                        <span className="font-semibold text-ink-800">{balance.remaining}</span>
                        <span className="text-ink-400">{` / ${balance.total} days`}</span>
                      </span>
                    </div>
                    <ProgressBar
                      value={balance.remaining}
                      max={balance.total}
                      accent={balance.accent}
                      label={`${balance.label}: ${balance.remaining} of ${balance.total} days remaining`}
                    />
                    {balance.pending ? (
                      <span className="text-xs font-semibold text-warning-600">
                        {`${String(balance.pending)} day(s) awaiting a decision`}
                      </span>
                    ) : null}
                    {/*
                      The three numbers spelled out, because the bar above shows two of them
                      as a ratio and a ratio is not what somebody asking "how much leave have
                      I taken" wants to read.
                    */}
                    <span className="text-xs text-ink-400 tabular-nums">
                      {`Entitled ${String(balance.total)} · taken ${String(balance.used)} · left ${String(balance.remaining)}`}
                    </span>

                    {/*
                      And, for an earned type, where the entitlement came from. This is the
                      question a prorated figure always prompts: not "how many" but "why not
                      the full year", and the eligible range answers it.
                    */}
                    {balance.entitlement ? (
                      <span className="text-xs text-ink-300">
                        {balance.entitlement.eligibleFrom === null
                          ? 'Not eligible for this leave type'
                          : `${String(balance.entitlement.eligibleWorkingDays)} eligible working days ÷ ${String(balance.entitlement.perDays)}${
                              balance.entitlement.prorated
                                ? ` · prorated from ${formatMediumDate(balance.entitlement.eligibleFrom)}`
                                : ''
                            }`}
                      </span>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card className="p-5 sm:p-6">
            <SectionHeading title="Leave History" description="Ten most recent requests." />

            {leave.isPending ? (
              <p role="status" className="py-6 text-center text-sm text-ink-400">
                Loading…
              </p>
            ) : requests.length === 0 ? (
              <p className="py-6 text-center text-sm text-ink-400">
                This person has not applied for leave.
              </p>
            ) : (
              <ul className="mt-4 flex flex-col divide-y divide-line-200">
                {requests.map((request) => (
                  <li key={request.id} className="flex flex-wrap items-center gap-3 py-3">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-ink-800">{request.label}</p>
                      <p className="text-xs text-ink-400">
                        {`${formatMediumDate(request.startDate)} – ${formatMediumDate(request.endDate)} · ${String(request.durationDays)} day(s)`}
                      </p>
                    </div>
                    <EnumBadge value={request.status} />
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>
    </>
  );
}

/**
 * Who decides this person's leave, in words rather than as a name to interpret.
 *
 * Three different answers, and a bare name could only carry one of them. Nobody named means
 * HR, which is the ordinary state and not a gap; their own name means they were appointed
 * their own manager and approve their own requests, which reads as a mistake unless it says
 * so.
 */
function approverLabel(person: {
  id: string;
  managerUserId: string | null;
  managerName: string | null;
}): string {
  if (!person.managerUserId) {
    return 'HR';
  }

  if (person.managerUserId === person.id) {
    return 'Themselves (own manager)';
  }

  return person.managerName ?? 'Their manager';
}

function Fact({ label, value }: { label: string; value: string }): React.JSX.Element {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-xs font-semibold tracking-wide text-ink-400 uppercase">{label}</dt>
      <dd className="text-sm font-medium break-words text-ink-800">{value}</dd>
    </div>
  );
}
