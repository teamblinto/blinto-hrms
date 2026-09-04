import type { AuthenticatedUser } from '@repo/types';
import { type FormEvent, useState } from 'react';

import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';
import { useToast } from '@/components/ui/toast-context';
import { useEmployeeBalances, useSetLeaveAllocation } from '@/data/queries';
import { ApiError } from '@/lib/api-client';

export interface LeaveAllocationDialogProps {
  person: AuthenticatedUser;
  onClose: () => void;
}

/**
 * Sets this employee's leave allowance by hand, per leave type.
 *
 * The case it exists for is somebody on terms of their own: a negotiated contract, a
 * long-service allowance, a person kept on different terms from the rest. No rule in the
 * system can express that -- a leave type describes everybody and an accrual describes the
 * calendar -- so it is the one figure an administrator states outright.
 *
 * The third control over one card, and deliberately distinct from both neighbours:
 *
 * - an **adjustment** corrects an entitlement by a few days, and is HR's;
 * - **already taken** states what somebody had off before this system existed;
 * - this replaces the **allowance itself**, which is a question about their employment.
 *
 * An empty field means "no allowance set", not zero. That is what makes the override
 * reversible: clearing a field hands the leave type its figure back, where a form that could
 * only ever write a number would leave an employee detached from the default for ever with
 * nothing on screen to say so. Zero typed deliberately is kept, and means no days.
 */
export function LeaveAllocationDialog({
  onClose,
  person,
}: LeaveAllocationDialogProps): React.JSX.Element {
  const balances = useEmployeeBalances(person.id);
  const save = useSetLeaveAllocation();
  const toast = useToast();
  const [error, setError] = useState<string | null>(null);
  /** Keyed by leave type, so each field is edited independently and saved together. */
  const [draft, setDraft] = useState<Record<string, string>>({});

  const rows = balances.data ?? [];

  /*
   * Only an allowance somebody actually set pre-fills the field.
   *
   * Showing the derived figure instead would make every row look like an override, and the
   * one thing this dialog has to communicate is which employees are on the leave type's terms
   * and which are not.
   */
  const valueFor = (leaveTypeId: string, manualAllocated: number | null): string =>
    draft[leaveTypeId] ?? (manualAllocated === null ? '' : String(manualAllocated));

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setError(null);

    /*
     * Only what actually changed is sent, for the same reason the opening-figure dialog does
     * it: each type is its own write, and posting the untouched ones would put an audit entry
     * against every leave type every time somebody corrected one of them.
     */
    const changed = rows.filter((row) => {
      const typed = draft[row.leaveTypeId];

      if (typed === undefined) {
        return false;
      }

      const value = typed.trim() === '' ? null : Number(typed);

      return value !== row.manualAllocated;
    });

    if (changed.length === 0) {
      onClose();

      return;
    }

    try {
      for (const row of changed) {
        const typed = draft[row.leaveTypeId] ?? '';

        await save.mutateAsync({
          userId: person.id,
          leaveTypeId: row.leaveTypeId,
          days: typed.trim() === '' ? null : Number(typed),
        });
      }

      onClose();
      toast.success('Allowance set', {
        description: `${person.fullName}'s leave allowance has been updated.`,
      });
    } catch (cause) {
      const message = cause instanceof ApiError ? cause.message : 'Could not set that allowance.';
      setError(message);
      toast.error('Not set', { description: message });
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title="Set leave allowance"
      description={`What ${person.fullName} is entitled to this leave year. Leave a field empty to use the allowance the leave type gives everybody.`}
      size="md"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={save.isPending}>
            Cancel
          </Button>
          <Button type="submit" form="leave-allocation-form" disabled={save.isPending}>
            {save.isPending ? 'Saving…' : 'Save'}
          </Button>
        </>
      }
    >
      <form
        id="leave-allocation-form"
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
                row.manualAllocated === null
                  ? `Currently ${String(row.allocated)} day(s), from the leave type. Type a number here to set a different allowance for ${person.fullName}.`
                  : `Set to ${String(row.manualAllocated)} day(s) for this employee. Clear the field to go back to what the leave type gives.`
              }
            >
              {(props) => (
                <Input
                  {...props}
                  type="number"
                  min={0}
                  max={366}
                  step={0.5}
                  // The derived figure as the placeholder, so an empty field still says what
                  // the employee will actually get.
                  placeholder={`${String(row.allocated)} (from the leave type)`}
                  value={valueFor(row.leaveTypeId, row.manualAllocated)}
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
          This is the allowance itself, not a correction to it. An adjustment adds or removes a few
          days and leaves the entitlement following the leave type; a figure here replaces it, so
          changing the leave type later will not change this employee.
        </p>
      </form>
    </Modal>
  );
}
