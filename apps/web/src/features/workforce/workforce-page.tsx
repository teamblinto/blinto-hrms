import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';

import pencilIcon from '@/assets/icons/pencil.svg';
import plusWhite from '@/assets/icons/plus-white.svg';
import trashIcon from '@/assets/icons/trash.svg';
import { ROUTES } from '@/app/navigation';
import { Avatar } from '@/components/ui/avatar';
import { IconButton } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Icon } from '@/components/ui/icon';
import { SearchInput, Select } from '@/components/ui/input';
import { TableFooter } from '@/components/ui/pagination';
import { DataTable, TableHeadRow, TableRow, Td, Th } from '@/components/ui/table';
import { DIRECTORY } from '@/data/fixtures';
import type { DirectoryEmployee } from '@/data/types';

const SORT_OPTIONS = [
  { label: 'Name (A-Z)', value: 'name-asc' },
  { label: 'Name (Z-A)', value: 'name-desc' },
  { label: 'Department', value: 'department' },
];

const PAGE_SIZE = 6;

function sortEmployees(employees: DirectoryEmployee[], sort: string): DirectoryEmployee[] {
  const sorted = [...employees];

  switch (sort) {
    case 'name-desc': {
      return sorted.sort((a, b) => b.name.localeCompare(a.name));
    }
    case 'department': {
      return sorted.sort((a, b) => a.department.localeCompare(b.department));
    }
    default: {
      return sorted.sort((a, b) => a.name.localeCompare(b.name));
    }
  }
}

export function WorkforcePage(): React.JSX.Element {
  const [employees, setEmployees] = useState<DirectoryEmployee[]>(DIRECTORY);
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState('name-asc');
  const [page, setPage] = useState(1);

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const matched = needle
      ? employees.filter(
          (employee) =>
            employee.name.toLowerCase().includes(needle) ||
            employee.role.toLowerCase().includes(needle) ||
            employee.department.toLowerCase().includes(needle),
        )
      : employees;

    return sortEmployees(matched, sort);
  }, [employees, query, sort]);

  const total = visible.length;
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="font-display text-3xl font-bold text-ink-900">Employee Directory</h1>
        <Link
          to={ROUTES.workforceNew}
          className="inline-flex items-center gap-2 rounded-lg bg-brand-500 px-5 py-3 text-base font-semibold text-white transition-colors hover:bg-brand-600"
        >
          <Icon src={plusWhite} size={12} />
          Add Employee
        </Link>
      </div>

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
          Short by:
          <Select
            aria-label="Sort employees"
            options={SORT_OPTIONS}
            value={sort}
            onChange={(event) => setSort(event.target.value)}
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
              <Th className="pr-6 text-right text-lg">Action</Th>
            </TableHeadRow>
          }
        >
          {visible.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE).map((employee) => (
            <TableRow key={employee.id}>
              <Td className="pl-6">
                <Link
                  to={`${ROUTES.teamOperations}/${employee.id}`}
                  className="flex items-center gap-3 rounded hover:underline"
                >
                  <Avatar name={employee.name} src={employee.avatarUrl} size={32} />
                  <span className="min-w-0">
                    <span className="block text-sm font-bold text-ink-800">{employee.name}</span>
                    <span className="block text-xs text-ink-400">{employee.title}</span>
                  </span>
                </Link>
              </Td>
              <Td className="text-ink-500">{employee.role}</Td>
              <Td className="text-ink-500">{employee.department}</Td>
              <Td className="pr-6">
                <span className="flex items-center justify-end gap-2">
                  <IconButton label={`Edit ${employee.name}`}>
                    <Icon src={pencilIcon} size={16} />
                  </IconButton>
                  <IconButton
                    label={`Remove ${employee.name}`}
                    onClick={() =>
                      setEmployees((previous) =>
                        previous.filter((entry) => entry.id !== employee.id),
                      )
                    }
                  >
                    <Icon src={trashIcon} size={16} />
                  </IconButton>
                </span>
              </Td>
            </TableRow>
          ))}
        </DataTable>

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
