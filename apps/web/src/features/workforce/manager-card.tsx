import { useState } from 'react';

import type { AuthenticatedUser } from '@repo/types';

import { Card } from '@/components/ui/card';
import { Field } from '@/components/ui/field';
import { Select } from '@/components/ui/input';
import { useToast } from '@/components/ui/toast-context';
import { useEmployees, useSetManager } from '@/data/queries';
import { ApiError } from '@/lib/api-client';

export interface ManagerCardProps {
  person: AuthenticatedUser;
}

/** How many people the picker offers. The directory is a few dozen, not a few thousand. */
const PAGE_SIZE = 200;

/**
 * Who this person reports to.
 *
 * Its own card rather than a field on the employment form, because it is not an ordinary
 * detail: naming a manager hands that manager the approval queue for this person's leave. It
 * carries its own capability for the same reason, and sits beside the access card where the
 * other decisions of that kind are made.
 *
 * The list includes the person themselves, deliberately. Somebody set as their own manager
 * approves their own leave, which is how the organisation records the people nobody sits
 * above -- so the option is offered plainly and labelled for what it does, rather than left
 * as a trick of picking your own name from a list.
 */
export function ManagerCard({ person }: ManagerCardProps): React.JSX.Element {
  const employees = useEmployees({ page: 1, pageSize: PAGE_SIZE });
  const setManager = useSetManager();
  const toast = useToast();
  const [error, setError] = useState<string | null>(null);

  const candidates = (employees.data?.items ?? []).filter(
    (candidate) => candidate.id !== person.id && candidate.status === 'ACTIVE',
  );

  function choose(managerUserId: string | null): void {
    setError(null);
    setManager.mutate(
      { id: person.id, managerUserId },
      {
        onError: (cause) => {
          const message =
            cause instanceof ApiError ? cause.message : 'Could not change the manager.';
          setError(message);
          toast.error('Manager not changed', { description: message });
        },
        onSuccess: () => {
          toast.success('Manager updated', {
            description:
              managerUserId === null
                ? `${person.firstName}’s leave now goes to HR.`
                : managerUserId === person.id
                  ? `${person.firstName} now approves their own leave.`
                  : `${person.firstName}’s leave now goes to their manager.`,
          });
        },
      },
    );
  }

  return (
    <Card className="flex flex-col gap-4 p-5 sm:p-6">
      <div>
        <h2 className="font-display text-xl leading-tight font-semibold tracking-tight text-ink-900">
          Reporting line
        </h2>
        <p className="mt-1 text-sm text-ink-500">
          Their manager decides their leave. With nobody named it goes to HR.
        </p>
      </div>

      <Field
        label="Reports to"
        hint="Choosing them as their own manager lets them approve their own leave."
      >
        {(props) => (
          <Select
            {...props}
            disabled={setManager.isPending || employees.isPending}
            value={person.managerUserId ?? ''}
            placeholder="Nobody — their leave goes to HR"
            options={[
              { value: person.id, label: `${person.fullName} (their own manager)` },
              ...candidates.map((candidate) => ({
                value: candidate.id,
                label: candidate.designation
                  ? `${candidate.fullName} — ${candidate.designation}`
                  : candidate.fullName,
              })),
            ]}
            onChange={(event) => {
              choose(event.target.value || null);
            }}
          />
        )}
      </Field>

      {person.managerUserId === person.id ? (
        <p className="rounded-xl bg-warning-50 px-4 py-3 text-sm text-warning-600 ring-1 ring-warning-500/25">
          {person.firstName} approves their own leave. Nobody else reviews it.
        </p>
      ) : null}

      {error ? (
        <p role="alert" className="text-sm font-semibold text-danger-500">
          {error}
        </p>
      ) : null}

      {setManager.isPending ? (
        <p role="status" className="text-sm text-ink-400">
          Saving…
        </p>
      ) : null}
    </Card>
  );
}

/** The people who report to this person, for the card that says so. */
export function ReportsNote({ person }: ManagerCardProps): React.JSX.Element | null {
  const employees = useEmployees({ page: 1, pageSize: PAGE_SIZE });
  const reports = (employees.data?.items ?? []).filter(
    (candidate) => candidate.managerUserId === person.id && candidate.id !== person.id,
  );

  if (reports.length === 0) {
    return null;
  }

  return (
    <p className="text-sm text-ink-500">
      <strong className="font-semibold text-ink-800">
        {reports.length} {reports.length === 1 ? 'person reports' : 'people report'}
      </strong>{' '}
      to {person.firstName}, so their leave comes here for a decision.
    </p>
  );
}

export function ManagerSection({ person }: ManagerCardProps): React.JSX.Element {
  return (
    <div className="flex flex-col gap-3">
      <ManagerCard person={person} />
      <ReportsNote person={person} />
    </div>
  );
}
