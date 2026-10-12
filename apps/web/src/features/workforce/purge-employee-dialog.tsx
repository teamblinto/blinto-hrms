import { useId, useState } from 'react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';
import { useToast } from '@/components/ui/toast-context';
import { usePurgeEmployee } from '@/data/queries';
import { ApiError } from '@/lib/api-client';

/** A name compared the way a person types it: case, and runs of spaces, do not matter. */
function normaliseName(name: string): string {
  return name.trim().replace(/\s+/g, ' ').toLocaleLowerCase();
}

export interface PurgeEmployeeDialogProps {
  person: { id: string; fullName: string };
  onClose: () => void;
  /** After the deletion has gone through; the person no longer exists. */
  onDeleted?: () => void;
}

/**
 * Confirms deleting a removed employee for good.
 *
 * The name has to be typed, not clicked: this is the one action in the application that
 * cannot be undone, and a confirmation button alone is the kind somebody presses on reflex.
 * The server checks the same name, so the guard holds even without this dialog.
 */
export function PurgeEmployeeDialog({
  onClose,
  onDeleted,
  person,
}: PurgeEmployeeDialogProps): React.JSX.Element {
  const toast = useToast();
  const purge = usePurgeEmployee();
  const inputId = useId();
  const [typed, setTyped] = useState('');
  const [error, setError] = useState<string | null>(null);

  const matches = normaliseName(typed) === normaliseName(person.fullName);

  async function confirm(): Promise<void> {
    setError(null);

    try {
      const result = await purge.mutateAsync({ id: person.id, confirmName: typed });
      const kept =
        result.reassigned.announcements + result.reassigned.events + result.reassigned.polls;

      toast.success(`${result.fullName} deleted permanently`, {
        description:
          kept > 0
            ? `Their records are gone. ${String(kept)} announcement${kept === 1 ? '' : 's'}, event${kept === 1 ? '' : 's'} or poll${kept === 1 ? '' : 's'} they wrote are now credited to you.`
            : 'Their account and every record that belonged to them are gone.',
      });
      onDeleted?.();
      onClose();
    } catch (cause) {
      const message =
        cause instanceof ApiError ? cause.message : 'Could not delete this employee. Try again.';

      setError(message);
    }
  }

  return (
    <Modal
      open
      onClose={purge.isPending ? () => undefined : onClose}
      title={`Delete ${person.fullName} permanently?`}
      description="This cannot be undone."
      size="sm"
    >
      <form
        className="flex flex-col gap-5 p-4 sm:p-6"
        onSubmit={(event) => {
          event.preventDefault();

          if (matches && !purge.isPending) {
            void confirm();
          }
        }}
      >
        <div className="rounded-xl bg-danger-50 px-4 py-3 text-sm leading-relaxed text-danger-700 ring-1 ring-danger-500/20">
          <p className="font-semibold">Deleted for good, with them:</p>
          <ul className="mt-1.5 list-disc pl-5">
            <li>their account and profile</li>
            <li>their attendance, leave requests and leave balances</li>
            <li>their notifications, votes and permission settings</li>
          </ul>
          <p className="mt-2">
            Records they approved for other people stay, without their name. Announcements, events
            and polls they wrote stay, credited to you.
          </p>
        </div>

        {error ? (
          <p
            role="alert"
            className="rounded-xl bg-danger-50 px-4 py-3 text-sm font-medium text-danger-700 ring-1 ring-danger-500/20"
          >
            {error}
          </p>
        ) : null}

        <div className="flex flex-col gap-2">
          <label htmlFor={inputId} className="text-sm font-medium text-ink-700">
            Type <span className="font-semibold text-ink-900">{person.fullName}</span> to confirm
          </label>
          <Input
            id={inputId}
            value={typed}
            autoComplete="off"
            spellCheck={false}
            onChange={(event) => setTyped(event.target.value)}
          />
        </div>

        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={purge.isPending}
            onClick={onClose}
          >
            Cancel
          </Button>
          <Button type="submit" variant="danger" size="sm" disabled={!matches || purge.isPending}>
            {purge.isPending ? 'Deleting…' : 'Delete permanently'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
