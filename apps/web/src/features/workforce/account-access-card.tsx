import type { AuthenticatedUser, Role as ApiRole } from '@repo/types';
import { useId, useState } from 'react';
import { useNavigate } from 'react-router-dom';

import { ROUTES } from '@/app/navigation';

import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Field } from '@/components/ui/field';
import { Select } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';
import { SectionHeading } from '@/components/ui/page-header';
import { useToast } from '@/components/ui/toast-context';
import {
  useRemoveEmployee,
  useRestoreEmployee,
  useUpdateEmployeeRole,
  useUpdateEmployeeStatus,
} from '@/data/queries';
import { can } from '@/features/auth/permissions';
import { useCurrentUser } from '@/features/auth/session-context';
import { ApiError } from '@/lib/api-client';
import { formatMediumDate } from '@/lib/format';

import {
  assignableAccessLevels,
  canManageAccessLevelOf,
  canManageAccountStateOf,
} from './access-levels';
import { PurgeEmployeeDialog } from './purge-employee-dialog';

/**
 * What one person may do here, and whether they still work here.
 *
 * The two belong on one card because they are the same decision at different ends of an
 * employment: granting access on the way in, withdrawing it on the way out. Separating them
 * would put "remove this person" somewhere a reader has to go looking for it, and this is
 * the screen where somebody already has the whole record in front of them.
 *
 * Rendered only for a caller who can act. Somebody who may not change a level should not be
 * shown a disabled select of levels -- that reads as a broken control rather than as an
 * absence of permission.
 */
export function AccountAccessCard({
  person,
}: {
  person: AuthenticatedUser;
}): React.JSX.Element | null {
  const actor = useCurrentUser();
  const toast = useToast();
  const updateRole = useUpdateEmployeeRole();
  const updateStatus = useUpdateEmployeeStatus();
  const remove = useRemoveEmployee();
  const restore = useRestoreEmployee();

  const hintId = useId();
  const [level, setLevel] = useState<ApiRole>(person.role);
  const [confirming, setConfirming] = useState(false);
  const [purging, setPurging] = useState(false);
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);

  const levels = assignableAccessLevels(actor.role);
  const isSelf = actor.id === person.id;
  const removed = person.deletedAt !== null;

  /*
   * Three capabilities, on two different rules, and they do not coincide.
   *
   * Levels and removal work at or below the caller's own level -- HR may make somebody HR,
   * and may offboard them. Enabling and disabling works strictly below it, so HR may not
   * switch off a colleague at its own level and no administrator may switch off another.
   * An HR reader looking at another HR account therefore sees the level control and not the
   * disable control, which is correct rather than an oversight.
   *
   * Each is also asked about *this* person, not just about the caller: the second half is
   * what stops HR reaching an administrator's account at all.
   */
  // Each is also a capability, since the bound alone no longer says who may act: an
  // administrator can hand the level switch to somebody, or take the state switch from HR.
  const mayManageLevel =
    can(actor, 'user:manage:roles') &&
    levels.length > 0 &&
    canManageAccessLevelOf(actor.role, person.role) &&
    !isSelf;
  const mayManageState =
    can(actor, 'user:manage:status') && canManageAccountStateOf(actor.role, person.role) && !isSelf;
  // Removal and restoration share the level bound -- whoever may not grant a level may not
  // remove somebody who holds it -- but are their own capability.
  const mayRemove =
    can(actor, 'user:delete') && canManageAccessLevelOf(actor.role, person.role) && !isSelf;

  // Deleting for good is a step past removal: only offered once somebody is removed, and
  // only to an administrator, because nothing brings the records back.
  const mayPurge = removed && can(actor, 'user:purge') && !isSelf;

  if (!mayManageLevel && !mayManageState && !mayRemove && !mayPurge) {
    return null;
  }

  // A pending signup has no account state to switch yet -- it is decided in the approvals
  // queue -- so the control would be offering something that cannot apply.
  const canToggleState = mayManageState && person.status !== 'PENDING';
  const disabled = person.status === 'SUSPENDED';

  const busy =
    updateRole.isPending || updateStatus.isPending || remove.isPending || restore.isPending;

  async function run(action: () => Promise<unknown>, failure: string): Promise<void> {
    setError(null);

    try {
      await action();
    } catch (cause) {
      const message = cause instanceof ApiError ? cause.message : failure;

      setError(message);
      toast.error(failure, { description: message });
    }
  }

  return (
    <Card className="p-5 sm:p-6">
      <SectionHeading
        title="Account access"
        description={
          removed
            ? 'This person has been removed. Their records are kept.'
            : 'What this account may do, and whether it is still active.'
        }
      />

      {error ? (
        <p
          role="alert"
          className="mt-4 rounded-xl bg-danger-50 px-4 py-3 text-sm font-medium text-danger-700 ring-1 ring-danger-500/20"
        >
          {error}
        </p>
      ) : null}

      {removed && !mayRemove && !mayPurge ? null : removed ? (
        /*
         * A removed employee gets no access-level control. Changing what a former employee
         * may do is a meaningless action, and offering it invites somebody to try it and
         * wonder why nothing happened. There are two things to do with a former employee --
         * bring them back, or, for an administrator, delete them for good -- and those are
         * the two offered.
         */
        <div className="mt-5 flex flex-col gap-3">
          <p className="text-sm leading-relaxed text-ink-600">
            Removed on {formatMediumDate(person.deletedAt ?? '')}. Their attendance and leave
            history are intact, and restoring brings the account back with the same employee number.
          </p>
          <div className="flex flex-wrap gap-3">
            {mayRemove ? (
              <Button
                variant="secondary"
                size="sm"
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    await restore.mutateAsync(person.id);
                    toast.success(`${person.fullName} restored`, {
                      description: 'They can sign in again.',
                    });
                  }, 'Could not restore this employee')
                }
              >
                {restore.isPending ? 'Restoring…' : 'Restore employee'}
              </Button>
            ) : null}
            {mayPurge ? (
              <Button variant="danger" size="sm" disabled={busy} onClick={() => setPurging(true)}>
                Delete permanently
              </Button>
            ) : null}
          </div>
        </div>
      ) : (
        <div className="mt-5 flex flex-col gap-6">
          {canToggleState ? (
            <div className="flex flex-col gap-2 rounded-xl bg-surface-subtle px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
              <div className="min-w-0">
                <p className="text-[13px] font-medium text-ink-700">
                  {disabled ? 'This account is switched off' : 'Account is active'}
                </p>
                <p className="mt-0.5 text-xs leading-relaxed text-ink-500">
                  {disabled
                    ? 'They cannot sign in. Everything else about the record is untouched, and switching it back on restores access immediately.'
                    : 'Switching it off blocks sign-in and ends any session open at the time. They stay in the directory and keep every record.'}
                </p>
              </div>
              <Button
                variant={disabled ? 'secondary' : 'danger'}
                size="sm"
                className="shrink-0"
                disabled={busy}
                onClick={() =>
                  void run(
                    async () => {
                      await updateStatus.mutateAsync({
                        id: person.id,
                        status: disabled ? 'ACTIVE' : 'SUSPENDED',
                      });
                      toast.success(
                        disabled
                          ? `${person.fullName} can sign in again`
                          : `${person.fullName} has been switched off`,
                        {
                          description: disabled
                            ? 'Their account is active.'
                            : 'Any session they had open has ended.',
                        },
                      );
                    },
                    disabled ? 'Could not enable this account' : 'Could not disable this account',
                  )
                }
              >
                {updateStatus.isPending
                  ? 'Saving…'
                  : disabled
                    ? 'Enable account'
                    : 'Disable account'}
              </Button>
            </div>
          ) : null}

          {mayManageLevel ? (
            <div className="flex flex-col gap-2">
              {/*
                The hint is deliberately outside this row.
                *
                `items-end` aligns to each child's bottom edge, and a `Field` carrying a
                hint ends at the hint -- so Save used to sit level with the explanatory
                text rather than with the control it applies to. Lifting the hint out of
                the row makes the select's own bottom edge the thing Save aligns to, and
                `size="md"` gives the button the same vertical padding as the select, so
                the two match in height rather than merely sharing a baseline.
              */}
              <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
                {/*
                  A bounded width. It held `flex-1` and stretched the whole width of a
                  full-page card for the sake of three short phrases, which reads as a
                  text field waiting for a sentence rather than as a choice between three
                  things.
                */}
                <Field label="Access level" className="w-full sm:w-80">
                  {(props) => (
                    <Select
                      {...props}
                      // Field only wires up its own hint, and this one lives outside it, so
                      // the association is made here rather than lost.
                      aria-describedby={hintId}
                      value={level}
                      onChange={(event) => setLevel(event.target.value as ApiRole)}
                      options={levels.map(({ value, label }) => ({ value, label }))}
                    />
                  )}
                </Field>
                <Button
                  // Nothing to save until it differs from what is stored, which also stops
                  // a stray click writing an audit entry for a change that was not one.
                  disabled={busy || level === person.role}
                  className="w-full sm:w-auto"
                  onClick={() =>
                    void run(async () => {
                      await updateRole.mutateAsync({ id: person.id, role: level });
                      toast.success('Access level updated', {
                        description: `${person.fullName} is now ${level.toLowerCase()}.`,
                      });
                    }, 'Could not change the access level')
                  }
                >
                  {updateRole.isPending ? 'Saving…' : 'Save'}
                </Button>
              </div>
              <p id={hintId} className="text-xs leading-relaxed text-ink-500">
                {levels.find((option) => option.value === level)?.summary}
              </p>
            </div>
          ) : null}

          {mayRemove ? (
            <div className="flex flex-col gap-2 border-t border-line-200 pt-5">
              <p className="text-[13px] font-medium text-ink-700">Remove from the organisation</p>
              <p className="text-xs leading-relaxed text-ink-500">
                For somebody who has left. They disappear from the directory and cannot sign in;
                attendance and leave history are kept, and this can be undone. To block access for a
                while without saying they have gone, disable the account instead.
              </p>
              <div className="mt-1">
                <Button
                  variant="danger"
                  size="sm"
                  disabled={busy}
                  onClick={() => setConfirming(true)}
                >
                  Remove employee
                </Button>
              </div>
            </div>
          ) : null}
        </div>
      )}

      {purging ? (
        <PurgeEmployeeDialog
          person={person}
          onClose={() => setPurging(false)}
          onDeleted={() => void navigate(`${ROUTES.workforce}?view=removed`, { replace: true })}
        />
      ) : null}

      {confirming ? (
        <Modal
          open
          onClose={() => setConfirming(false)}
          title={`Remove ${person.fullName}?`}
          description="They will lose access immediately, including any session open right now."
          size="sm"
        >
          <div className="flex flex-col gap-5 p-4 sm:p-6">
            <p className="text-sm leading-relaxed text-ink-600">
              Their attendance records, leave history, and past approvals are kept, so reports
              covering earlier months do not change. You can restore the account afterwards.
            </p>
            <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
              <Button variant="secondary" size="sm" onClick={() => setConfirming(false)}>
                Cancel
              </Button>
              <Button
                variant="danger"
                size="sm"
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    await remove.mutateAsync(person.id);
                    setConfirming(false);
                    toast.success(`${person.fullName} removed`, {
                      description: 'Their history is kept and this can be undone.',
                    });
                  }, 'Could not remove this employee')
                }
              >
                {remove.isPending ? 'Removing…' : 'Remove employee'}
              </Button>
            </div>
          </div>
        </Modal>
      ) : null}
    </Card>
  );
}
