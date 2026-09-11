import { useState } from 'react';
import { generatePath, Link } from 'react-router-dom';

import { ROUTES } from '@/app/navigation';
import { Avatar } from '@/components/ui/avatar';
import { Card } from '@/components/ui/card';
import { EnumBadge } from '@/components/ui/enum-badge';
import { SearchInput } from '@/components/ui/input';
import { PageHeader } from '@/components/ui/page-header';
import { TableFooter } from '@/components/ui/pagination';
import { DataTable, TableHeadRow, TableRow, Td, Th } from '@/components/ui/table';
import { useEmployees } from '@/data/queries';
import { useCurrentUser } from '@/features/auth/session-context';

const PAGE_SIZE = 20;

/**
 * Who may do what: the way in to each person's switches.
 *
 * Administrators only, by the sidebar entry and the route alike. The list itself is the
 * ordinary directory -- a person's access is edited on their own page, and this exists so an
 * administrator has one place to start from rather than remembering to look for a button on
 * every profile.
 *
 * An administrator's row has no editor to open: they hold everything, and the way to change
 * that is their access level. The signed-in person's row has none either, because the server
 * refuses a self-edit and a page of switches that cannot be pressed would only invite trying.
 */
export function PermissionsPage(): React.JSX.Element {
  const me = useCurrentUser();
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const employees = useEmployees({ page, pageSize: PAGE_SIZE, search: query || undefined });

  const items = employees.data?.items ?? [];
  const total = employees.data?.total ?? 0;
  const pageCount = employees.data?.totalPages ?? 1;

  return (
    <>
      <PageHeader
        title="Permissions"
        description="Each person starts with their access level's defaults. Open somebody to grant or take away individual modules."
      />

      <SearchInput
        label="Search people"
        containerClassName="w-full sm:w-72"
        className="py-2"
        value={query}
        onChange={(event) => {
          setQuery(event.target.value);
          setPage(1);
        }}
      />

      <Card className="overflow-hidden">
        <DataTable
          label="People and their access"
          minWidth={640}
          head={
            <TableHeadRow>
              <Th className="pl-6 text-lg">Employee</Th>
              <Th className="text-lg">Access level</Th>
              <Th className="pr-6 text-right text-lg">Permissions</Th>
            </TableHeadRow>
          }
        >
          {items.map((employee) => {
            const editable = employee.role !== 'ADMIN' && employee.id !== me.id;

            return (
              <TableRow key={employee.id}>
                <Td label="Employee" className="pl-6">
                  <span className="flex items-center gap-3">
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
                        {employee.designation ?? employee.email}
                      </span>
                    </span>
                  </span>
                </Td>
                <Td label="Access level">
                  <EnumBadge value={employee.role} />
                </Td>
                <Td label="Permissions" className="pr-6 text-right">
                  {editable ? (
                    <Link
                      to={generatePath(ROUTES.permissionsFor, { userId: employee.id })}
                      className="text-sm font-semibold text-brand-500 hover:text-brand-600"
                    >
                      Manage
                    </Link>
                  ) : (
                    <span className="text-sm text-ink-400">
                      {employee.id === me.id ? 'Your own account' : 'Holds everything'}
                    </span>
                  )}
                </Td>
              </TableRow>
            );
          })}
        </DataTable>

        {employees.isPending ? (
          <p role="status" className="px-6 py-10 text-center text-sm text-ink-400">
            Loading…
          </p>
        ) : total === 0 ? (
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
