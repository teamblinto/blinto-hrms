import { useState } from 'react';

import type { AuthenticatedUser, PersonSummary } from '@repo/types';

import { Avatar } from '@/components/ui/avatar';
import { Card } from '@/components/ui/card';
import { SearchInput, Select } from '@/components/ui/input';
import { PageHeader } from '@/components/ui/page-header';
import { TableFooter } from '@/components/ui/pagination';
import { DataTable, TableHeadRow, TableRow, Td, Th } from '@/components/ui/table';
import { useToast } from '@/components/ui/toast-context';
import { useDirectory, useEmployees, useSetManager } from '@/data/queries';
import { ApiError } from '@/lib/api-client';

const PAGE_SIZE = 20;

/**
 * Who reports to whom, as one screen.
 *
 * The reporting line is editable on each employee's own page as well, and this exists because
 * that is the wrong shape for the job people actually do: setting up the chart, or checking it
 * after somebody leaves, means looking at everybody at once. Opening thirty profiles to answer
 * "who still has no manager" is how a chart goes stale.
 *
 * Every change saves on its own, immediately. There is no Save button because there is no
 * draft: each row is one independent decision, and a page-wide save would invite half of it
 * succeeding with nothing to say which half.
 */
export function ManagersPage(): React.JSX.Element {
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);

  const people = useEmployees({ page, pageSize: PAGE_SIZE, search: query || undefined });
  /*
   * Everybody, from the unpaged directory rather than a large page of the list above.
   *
   * Anybody may be anybody's manager, so the dropdown has to offer the whole organisation --
   * and searching for one person must not shrink the list of people they can report to. The
   * paged endpoint refuses a page above its cap, which rendered a dropdown with no options in
   * it and nothing to say why.
   */
  const directory = useDirectory();
  const setManager = useSetManager();
  const toast = useToast();
  /** The row currently being written, so only its own dropdown goes quiet. */
  const [saving, setSaving] = useState<string | null>(null);

  const rows = people.data?.items ?? [];
  const everyone = directory.data ?? [];

  function choose(person: AuthenticatedUser, managerUserId: string | null): void {
    setSaving(person.id);
    setManager.mutate(
      { id: person.id, managerUserId },
      {
        onError: (cause) => {
          toast.error('Manager not changed', {
            description:
              cause instanceof ApiError ? cause.message : 'Could not change the manager.',
          });
        },
        onSettled: () => {
          setSaving(null);
        },
        onSuccess: () => {
          toast.success(`${person.firstName}’s manager updated`, {
            description: describe(person, managerUserId, everyone),
          });
        },
      },
    );
  }

  return (
    <>
      <PageHeader
        title="Managers"
        description="Who each employee reports to. Their manager decides their leave; with nobody named it goes to HR."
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

      {/*
        Said out loud rather than left as an empty dropdown.

        A picker with nothing in it looks like an organisation with one employee, and the one
        thing it must never do is quietly offer fewer people than exist.
      */}
      {directory.isError ? (
        <p role="alert" className="text-sm font-semibold text-danger-500">
          The list of people could not be loaded, so the dropdowns are empty. Reload the page to try
          again.
        </p>
      ) : null}

      <Card className="overflow-hidden">
        <DataTable
          label="Employees and their managers"
          minWidth={720}
          head={
            <TableHeadRow>
              <Th className="pl-6">Employee</Th>
              <Th>Department</Th>
              <Th className="pr-6">Reports to</Th>
            </TableHeadRow>
          }
        >
          {rows.map((person) => (
            <TableRow key={person.id}>
              <Td label="Employee" className="pl-6">
                <span className="flex items-center gap-3">
                  <Avatar name={person.fullName} src={person.avatarUrl ?? undefined} size={32} />
                  <span className="min-w-0">
                    <span className="block text-sm font-bold text-ink-800">{person.fullName}</span>
                    <span className="block text-xs text-ink-400">
                      {person.designation ?? person.email}
                    </span>
                  </span>
                </span>
              </Td>

              <Td label="Department" className="text-ink-500">
                {person.department ?? '—'}
              </Td>

              <Td label="Reports to" className="pr-6">
                <span className="flex flex-col gap-1">
                  <Select
                    aria-label={`Manager for ${person.fullName}`}
                    className="py-2"
                    disabled={saving === person.id || directory.isPending}
                    value={person.managerUserId ?? ''}
                    placeholder="Nobody — leave goes to HR"
                    options={optionsFor(person, everyone)}
                    onChange={(event) => {
                      choose(person, event.target.value || null);
                    }}
                  />
                  {/*
                    Said out loud on the row, because a dropdown showing somebody's own name is
                    the one option whose consequence is not obvious from reading it.
                  */}
                  {person.managerUserId === person.id ? (
                    <span className="text-xs font-semibold text-warning-600">
                      Approves their own leave
                    </span>
                  ) : null}
                </span>
              </Td>
            </TableRow>
          ))}
        </DataTable>

        {people.isPending ? (
          <p role="status" className="px-6 py-10 text-center text-sm text-ink-400">
            Loading…
          </p>
        ) : rows.length === 0 ? (
          <p className="px-6 py-10 text-center text-base text-ink-400">
            No employees match that search.
          </p>
        ) : null}

        <TableFooter
          page={page}
          pageCount={people.data?.totalPages ?? 1}
          pageSize={PAGE_SIZE}
          total={people.data?.total ?? 0}
          onPageChange={setPage}
          className="border-t border-line-300"
        />
      </Card>
    </>
  );
}

/**
 * The choices for one row.
 *
 * Their own name comes first and is labelled for what it does. Somebody set as their own
 * manager approves their own leave, which is how the people nobody sits above are recorded --
 * offering it plainly beats leaving it as a trick of picking your own name out of a list.
 */
function optionsFor(
  person: AuthenticatedUser,
  everyone: readonly PersonSummary[],
): { value: string; label: string }[] {
  return [
    { value: person.id, label: `${person.fullName} (their own manager)` },
    ...everyone
      // Their own row is already offered above, as the self option.
      .filter((candidate) => candidate.id !== person.id)
      .map((candidate) => ({
        value: candidate.id,
        label: candidate.designation
          ? `${candidate.fullName} — ${candidate.designation}`
          : candidate.fullName,
      })),
  ];
}

/** What actually changed, in the words the reader needs rather than an id. */
function describe(
  person: AuthenticatedUser,
  managerUserId: string | null,
  everyone: readonly PersonSummary[],
): string {
  if (managerUserId === null) {
    return 'Their leave now goes to HR.';
  }

  if (managerUserId === person.id) {
    return 'They now approve their own leave. Nobody else reviews it.';
  }

  const manager = everyone.find((candidate) => candidate.id === managerUserId);

  return `Their leave now goes to ${manager?.fullName ?? 'their manager'}.`;
}
