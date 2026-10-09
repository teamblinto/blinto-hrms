import { useId, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';

import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { FilterSelect } from '@/components/ui/filter-select';
import { EnumBadge } from '@/components/ui/enum-badge';
import { PageHeader } from '@/components/ui/page-header';
import { SearchInput } from '@/components/ui/input';
import { TableFooter } from '@/components/ui/pagination';
import { DataTable, TableHeadRow, TableRow, Td, Th } from '@/components/ui/table';
import { useToast } from '@/components/ui/toast-context';
import { useDepartments, useEmployees, useRestoreEmployee } from '@/data/queries';
import { can } from '@/features/auth/permissions';
import { useCurrentUser } from '@/features/auth/session-context';
import { useClearSection } from '@/features/notifications/use-clear-section';
import { OnboardingInProgress } from '@/features/onboarding/onboarding-in-progress';
import { ApiError } from '@/lib/api-client';

import { canManageAccessLevelOf } from './access-levels';
import { AddEmployeeDialog } from './add-employee-dialog';
import { PurgeEmployeeDialog } from './purge-employee-dialog';
import { SignupApprovals } from './signup-approvals';

const PAGE_SIZE = 10;

export function WorkforcePage(): React.JSX.Element {
  // A count beside "Workforce" claims somebody joined, left, or is awaiting approval. Opening
  // the page is what answers that claim, so it is what retires the number.
  useClearSection('WORKFORCE');

  const user = useCurrentUser();
  // Two ways in, two switches: entering somebody outright, and approving a signup. The
  // queue asks the server only when it may be shown, so a reader without the capability is
  // not sent a 403 on every visit.
  const canOnboard = can(user, 'user:create');
  const canApproveSignups = can(user, 'signup:approve');

  const [query, setQuery] = useState('');
  const [departmentId, setDepartmentId] = useState('');
  const [page, setPage] = useState(1);
  /*
   * Current staff or former staff, never both at once.
   *
   * Mixing them would mean every row has to say which it is, and the one place that forgot
   * would show somebody who left as though they still worked here. Two views, one of which
   * is plainly labelled, is the honest arrangement -- and it gives a removed employee
   * somewhere to be found, which is what makes restoring one possible at all.
   */
  // Opened on the removed list by `?view=removed`, which is where deleting somebody for good
  // from their own page returns to.
  const [searchParams] = useSearchParams();
  const [showRemoved, setShowRemoved] = useState(searchParams.get('view') === 'removed');
  const toast = useToast();
  const restore = useRestoreEmployee();
  const [purging, setPurging] = useState<{ id: string; fullName: string } | null>(null);
  const mayRestore = can(user, 'user:delete');
  const mayPurge = can(user, 'user:purge');
  // The removed list carries its two actions on each row; the directory carries none.
  const showActions = showRemoved && (mayRestore || mayPurge);
  const [onboarding, setOnboarding] = useState(false);
  const departmentFilterId = useId();

  const departments = useDepartments();
  // Filtering and paging happen on the server, so the table shows the whole workforce
  // rather than whichever slice the client happened to load.
  const { data, isPending } = useEmployees({
    page,
    pageSize: PAGE_SIZE,
    ...(query.trim() ? { search: query.trim() } : {}),
    ...(departmentId ? { departmentId } : {}),
    ...(showRemoved ? { deleted: true } : {}),
  });

  const visible = data?.items ?? [];
  const total = data?.total ?? 0;
  const pageCount = data?.totalPages ?? 1;

  return (
    <>
      <PageHeader
        title="Employee Directory"
        description={
          showRemoved
            ? 'People who have been removed. Their attendance and leave history are kept.'
            : 'Everyone with an account, and anyone waiting for one.'
        }
        actions={
          /*
            Hidden on the removed view, where it would be beside the point: that list is for
            bringing somebody back, and a new account is the one thing it must not offer as
            the answer to finding a former colleague there.
          */
          showRemoved || !canOnboard ? undefined : (
            <Button onClick={() => setOnboarding(true)}>Onboard employee</Button>
          )
        }
      />

      {onboarding ? <AddEmployeeDialog onClose={() => setOnboarding(false)} /> : null}

      {/*
        People arrive by signing up with Google, so the queue sits above the directory:
        somebody waiting here is the only thing on this page that needs acting on. The
        panel hides itself when the queue is empty, and both HR and administrators see it.
      */}
      {showRemoved || !canApproveSignups ? null : <SignupApprovals />}

      {/* New joiners still working through their checklist, for whoever may read them. */}
      {showRemoved || !can(user, 'user:read:any') ? null : <OnboardingInProgress />}

      {/*
        Two groups, not three peers. Searching and filtering both narrow the list below and
        belong together on the left; the removed-employees link goes somewhere else entirely
        and sits apart. With all three in one `justify-between` row the filter floated in the
        middle, reading as unrelated to the search beside it.
      */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex w-full flex-wrap items-center gap-3 sm:w-auto">
          <SearchInput
            label="Search the employee directory"
            containerClassName="w-full sm:w-64"
            // Matched to the filter beside it: same vertical padding, so the two controls
            // share a baseline and a height instead of being a pixel or two apart.
            className="py-2"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setPage(1);
            }}
          />

          <div className="flex w-full items-center gap-2 sm:w-auto">
            {/* <label
              htmlFor={departmentFilterId}
              className="shrink-0 text-sm font-medium text-ink-600"
            >
              Department
            </label> */}

            <FilterSelect
              // No `label`: the word above is the name, and an `aria-label` here would
              // override what a sighted reader can see rather than agree with it.
              id={departmentFilterId}
              allLabel="All departments"
              options={(departments.data ?? []).map((option) => ({
                label: option.name,
                value: option.id,
              }))}
              value={departmentId}
              onChange={(next) => {
                setDepartmentId(next);
                setPage(1);
              }}
              className="w-full sm:w-64"
            />
          </div>
        </div>

        {/*
          A link rather than a tab strip or a toggle switch. Former employees are looked at
          rarely -- to check a leaving date, or to undo a removal -- and giving that its own
          permanent tab beside the directory would overstate how often anybody wants it.
        */}
        <Button
          variant="ghost"
          size="sm"
          onClick={() => {
            setShowRemoved((current) => !current);
            // Page 4 of the directory is not page 4 of the removed list.
            setPage(1);
          }}
        >
          {showRemoved ? 'Back to the directory' : 'View removed employees'}
        </Button>
      </div>

      <Card className="overflow-hidden">
        <DataTable
          label="Employee directory"
          minWidth={820}
          head={
            <TableHeadRow>
              <Th className="pl-6 text-lg">Employee</Th>
              <Th className="text-lg">Role</Th>
              <Th className="text-lg">Department</Th>
              <Th className={showActions ? 'text-lg' : 'pr-6 text-right text-lg'}>Access</Th>
              {showActions ? <Th className="pr-6 text-right text-lg">Actions</Th> : null}
            </TableHeadRow>
          }
        >
          {visible.map((employee) => (
            <TableRow key={employee.id}>
              {/* The link fills the cell, so the pointer is honest across the whole of it. */}
              <Td label="Employee" className="pl-6">
                <Link
                  to={`/workforce/${employee.id}`}
                  // `group-hover` rather than `hover`: the whole row is the target, so the
                  // name should respond when the pointer is anywhere along it.
                  className="flex items-center gap-3 rounded-lg transition-colors duration-150 group-hover:text-brand-600"
                >
                  <Avatar
                    name={employee.fullName}
                    src={employee.avatarUrl ?? undefined}
                    size={32}
                  />
                  <span className="min-w-0">
                    <span className="block text-sm font-bold text-ink-800">
                      {employee.fullName}
                    </span>
                    <span className="block text-xs text-ink-400">{employee.employeeId ?? '—'}</span>
                  </span>
                </Link>
              </Td>
              <Td label="Role" className="text-ink-500">
                {employee.designation ?? '—'}
              </Td>
              <Td label="Department" className="text-ink-500">
                {employee.department ?? '—'}
              </Td>
              <Td label="Access" className={showActions ? undefined : 'pr-6'}>
                <span
                  className={showActions ? 'flex items-center' : 'flex items-center justify-end'}
                >
                  <EnumBadge value={employee.role} />
                </span>
              </Td>
              {showActions ? (
                <Td label="Actions" className="pr-6">
                  <span className="flex flex-wrap items-center justify-end gap-2">
                    {mayRestore && canManageAccessLevelOf(user.role, employee.role) ? (
                      <Button
                        variant="secondary"
                        size="sm"
                        aria-label={`Restore ${employee.fullName}`}
                        disabled={restore.isPending}
                        onClick={() => {
                          restore.mutate(employee.id, {
                            onSuccess: () =>
                              toast.success(`${employee.fullName} restored`, {
                                description: 'They are back in the directory and can sign in.',
                              }),
                            onError: (cause) =>
                              toast.error('Could not restore this employee', {
                                description:
                                  cause instanceof ApiError ? cause.message : 'Try again.',
                              }),
                          });
                        }}
                      >
                        {restore.isPending && restore.variables === employee.id
                          ? 'Restoring…'
                          : 'Restore'}
                      </Button>
                    ) : null}
                    {mayPurge && employee.id !== user.id ? (
                      <Button
                        variant="danger"
                        size="sm"
                        aria-label={`Delete ${employee.fullName} permanently`}
                        disabled={restore.isPending}
                        onClick={() => setPurging({ id: employee.id, fullName: employee.fullName })}
                      >
                        Delete permanently
                      </Button>
                    ) : null}
                  </span>
                </Td>
              ) : null}
            </TableRow>
          ))}
        </DataTable>

        {!isPending && total === 0 ? (
          <p className="px-6 py-10 text-center text-base text-ink-400">
            {showRemoved ? 'Nobody has been removed.' : 'No employees match that search.'}
          </p>
        ) : null}

        {purging ? <PurgeEmployeeDialog person={purging} onClose={() => setPurging(null)} /> : null}

        <TableFooter
          page={page}
          pageCount={pageCount}
          pageSize={PAGE_SIZE}
          total={total}
          onPageChange={setPage}
          className="border-t border-line-300"
        />
      </Card>
    </>
  );
}
