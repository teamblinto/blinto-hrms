import { useState } from 'react';
import { Link } from 'react-router-dom';

import { Avatar } from '@/components/ui/avatar';
import { Card } from '@/components/ui/card';
import { EnumBadge } from '@/components/ui/enum-badge';
import { PageHeader } from '@/components/ui/page-header';
import { SearchInput, Select } from '@/components/ui/input';
import { TableFooter } from '@/components/ui/pagination';
import { DataTable, TableHeadRow, TableRow, Td, Th } from '@/components/ui/table';
import { useDepartments, useEmployees } from '@/data/queries';
import { useClearSection } from '@/features/notifications/use-clear-section';

import { SignupApprovals } from './signup-approvals';

const PAGE_SIZE = 10;

export function WorkforcePage(): React.JSX.Element {
  // A count beside "Workforce" claims somebody joined, left, or is awaiting approval. Opening
  // the page is what answers that claim, so it is what retires the number.
  useClearSection('WORKFORCE');

  const [query, setQuery] = useState('');
  const [departmentId, setDepartmentId] = useState('');
  const [page, setPage] = useState(1);

  const departments = useDepartments();
  // Filtering and paging happen on the server, so the table shows the whole workforce
  // rather than whichever slice the client happened to load.
  const { data, isPending } = useEmployees({
    page,
    pageSize: PAGE_SIZE,
    ...(query.trim() ? { search: query.trim() } : {}),
    ...(departmentId ? { departmentId } : {}),
  });

  const visible = data?.items ?? [];
  const total = data?.total ?? 0;
  const pageCount = data?.totalPages ?? 1;

  return (
    <>
      <PageHeader
        title="Employee Directory"
        description="Everyone with an account, and anyone waiting for one."
      />

      {/*
        People arrive by signing up with Google, so the queue sits above the directory:
        somebody waiting here is the only thing on this page that needs acting on. The
        panel hides itself when the queue is empty, and both HR and administrators see it.
      */}
      <SignupApprovals />

      <div className="flex flex-wrap items-center justify-between gap-4">
        <SearchInput
          label="Search the employee directory"
          containerClassName="w-full sm:w-[228px]"
          className="py-2.5"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setPage(1);
          }}
        />

        <label className="flex items-center gap-2 text-lg text-ink-700">
          Department:
          <Select
            aria-label="Filter by department"
            options={[
              { label: 'All Departments', value: '' },
              ...(departments.data ?? []).map((option) => ({
                label: option.name,
                value: option.id,
              })),
            ]}
            value={departmentId}
            onChange={(event) => {
              setDepartmentId(event.target.value);
              setPage(1);
            }}
            className="border-0 py-1 font-display text-lg font-bold text-ink-900 shadow-none"
          />
        </label>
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
              <Th className="pr-6 text-right text-lg">Access</Th>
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
                    <span className="block text-xs text-ink-400">
                      {employee.employeeCode ? `#${employee.employeeCode}` : '—'}
                    </span>
                  </span>
                </Link>
              </Td>
              <Td label="Role" className="text-ink-500">
                {employee.designation ?? '—'}
              </Td>
              <Td label="Department" className="text-ink-500">
                {employee.department ?? '—'}
              </Td>
              <Td label="Access" className="pr-6">
                <span className="flex items-center justify-end">
                  <EnumBadge value={employee.role} />
                </span>
              </Td>
            </TableRow>
          ))}
        </DataTable>

        {!isPending && total === 0 ? (
          <p className="px-6 py-10 text-center text-base text-ink-400">
            No employees match that search.
          </p>
        ) : null}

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
