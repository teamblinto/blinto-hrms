import type { AuthenticatedUser } from '@repo/types';
import { type FormEvent, useState } from 'react';

import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';
import { useToast } from '@/components/ui/toast-context';
import { useEmployeeBalances, useSetOpeningUsed } from '@/data/queries';
import { ApiError } from '@/lib/api-client';

export interface OpeningBalanceDialogProps {
  person: AuthenticatedUser;
  onClose: () => void;
}

/**
 * Leave this employee had already taken before the system was keeping the record.
 *
 * The case it exists for is adoption: an organisation installs this in September, and the
 * days everybody took between January and then are not in it. Without somewhere to say so,
 * every balance overstates what is left for the rest of the year.
 *
 * Deliberately not the same control as an entitlement adjustment, which sits with HR. An
 * adjustment says "you are owed two more days"; this says "you have already had five". Both
 * move the remaining figure, only one of them is a claim about the past, and only this one
 * can be checked against nothing at all -- which is why it is an administrator's.
 *
 * A figure rather than an increment, so saving twice is the same as saving once and a
 * correction is simply the right number. The current value is shown for the same reason:
 * somebody arriving to fix a mistake needs to see what is already recorded.
 */
export function OpeningBalanceDialog({
  onClose,
  person,
}: OpeningBalanceDialogProps): React.JSX.Element {
  const balances = useEmployeeBalances(person.id);
  const save = useSetOpeningUsed();
  const toast = useToast();
  const [error, setError] = useState<string | null>(null);
  /** Keyed by leave type, so each field is edited independently and saved together. */
  const [draft, setDraft] = useState<Record<string, string>>({});

  const rows = balances.data ?? [];
  const valueFor = (leaveTypeId: string, openingUsed: number): string =>
    draft[leaveTypeId] ?? String(openingUsed);

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setError(null);

    /*
     * Only what actually changed is sent.
     *
     * Each type is its own write, and posting the untouched ones would put an audit entry
     * against every leave type every time somebody corrected one of them -- which would make
     * the log useless for the one question it is kept for: who set this figure.
     */
    const changed = rows.filter(
      (row) =>
        draft[row.leaveTypeId] !== undefined && Number(draft[row.leaveTypeId]) !== row.openingUsed,
    );

    if (changed.length === 0) {
      onClose();

      return;
    }

    try {
      for (const row of changed) {
        await save.mutateAsync({
          userId: person.id,
          leaveTypeId: row.leaveTypeId,
          days: Number(draft[row.leaveTypeId]),
        });
      }

      onClose();
      toast.success('Recorded', {
        description: `${person.fullName}'s balances now account for leave taken before this system.`,
      });
    } catch (cause) {
      const message = cause instanceof ApiError ? cause.message : 'Could not record those days.';
      setError(message);
      toast.error('Not recorded', { description: message });
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title="Leave already taken"
      description={`Days ${person.fullName} had taken before this system was keeping the record. Counted as taken, so their remaining balance accounts for it.`}
      size="md"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={save.isPending}>
            Cancel
          </Button>
          <Button type="submit" form="opening-balance-form" disabled={save.isPending}>
            {save.isPending ? 'Saving…' : 'Save'}
          </Button>
        </>
      }
    >
      <form
        id="opening-balance-form"
        onSubmit={(event) => void handleSubmit(event)}
        className="flex flex-col gap-5"
      >
        {error ? (
          <p role="alert" className="rounded-lg bg-danger-50 px-4 py-3 text-sm text-danger-700">
            {error}
          </p>
        ) : null}

        {balances.isPending ? (
          <p role="status" className="py-6 text-center text-sm text-ink-400">
            Loading…
          </p>
        ) : rows.length === 0 ? (
          <p className="py-6 text-center text-sm text-ink-400">
            This employee has no leave allocations yet.
          </p>
        ) : (
          rows.map((row) => (
            <Field
              key={row.leaveTypeId}
              label={row.leaveTypeName}
              hint={
                row.openingUsed > 0
                  ? `${String(row.openingUsed)} recorded. Of ${String(row.used)} taken in total, ${String(row.used - row.openingUsed)} came from requests here.`
                  : `${String(row.used)} day(s) taken through this system so far.`
              }
            >
              {(props) => (
                <Input
                  {...props}
                  type="number"
                  min={0}
                  max={366}
                  step={0.5}
                  value={valueFor(row.leaveTypeId, row.openingUsed)}
                  onChange={(event) => {
                    setDraft((current) => ({
                      ...current,
                      [row.leaveTypeId]: event.target.value,
                    }));
                  }}
                />
              )}
            </Field>
          ))
        )}

        <p className="text-xs leading-relaxed text-ink-400">
          This is not an adjustment. An adjustment changes what somebody is entitled to; this
          records days they have already had, so it shows up as taken and reduces what is left.
        </p>
      </form>
    </Modal>
  );
}
