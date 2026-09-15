import { useState } from 'react';

import type { PersonSummary, Team } from '@repo/types';

import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Input, Select, Textarea } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';
import { Switch } from '@/components/ui/switch';
import { useToast } from '@/components/ui/toast-context';
import { useCreateTeam, useUnassignedPeople, useUpdateTeam } from '@/data/queries';
import { ApiError } from '@/lib/api-client';
import { cn } from '@/lib/cn';

export interface TeamDialogProps {
  onClose: () => void;
  /** The team being edited, or null to create one. */
  team: Team | null;
}

interface Draft {
  name: string;
  description: string;
  plannedSize: string;
  memberIds: string[];
  leadUserId: string | null;
  isActive: boolean;
}

function draftFrom(team: Team | null): Draft {
  return {
    name: team?.name ?? '',
    description: team?.description ?? '',
    plannedSize: team?.plannedSize ? String(team.plannedSize) : '',
    memberIds: team?.members.map((member) => member.id) ?? [],
    leadUserId: team?.lead?.id ?? null,
    isActive: team?.isActive ?? true,
  };
}

/**
 * Creating a team, or editing one -- name, size, membership, and lead in a single save.
 *
 * One dialog for both, because they are the same form: a team with no members yet is what a
 * new one is, and splitting them would mean maintaining the member picker twice. One save for
 * all four, because the screen presents a team as one thing -- three requests could
 * half-succeed, leaving it renamed but not reassigned with nothing to say which half took.
 *
 * The candidates are the team's own members plus everybody currently in no team. Somebody in
 * *another* team is deliberately absent: moving them is an edit to the team they are leaving,
 * made there, rather than something that can happen to a team an administrator is not looking
 * at.
 *
 * Mounted only while it is open, which is what lets the draft be plain initial state. Keeping
 * it mounted and resetting on open would mean a form whose contents depend on when an effect
 * last ran -- and the failure mode of getting that wrong is the previous team's name sitting
 * in the field of the one just opened.
 */
export function TeamDialog({ onClose, team }: TeamDialogProps): React.JSX.Element {
  const [draft, setDraft] = useState<Draft>(() => draftFrom(team));
  const [error, setError] = useState<string | null>(null);
  const unassigned = useUnassignedPeople();
  const create = useCreateTeam();
  const update = useUpdateTeam();
  const toast = useToast();

  const candidates: PersonSummary[] = [...(team?.members ?? []), ...(unassigned.data ?? [])].filter(
    (person, index, all) => all.findIndex((other) => other.id === person.id) === index,
  );
  const chosen = candidates.filter((person) => draft.memberIds.includes(person.id));
  const saving = create.isPending || update.isPending;

  function toggle(personId: string): void {
    setDraft((current) => {
      const memberIds = current.memberIds.includes(personId)
        ? current.memberIds.filter((id) => id !== personId)
        : [...current.memberIds, personId];

      return {
        ...current,
        memberIds,
        // Dropping the lead from the membership drops the appointment with it, which is what
        // the server does too. Leaving it set would offer a save the server would refuse.
        leadUserId: memberIds.includes(current.leadUserId ?? '') ? current.leadUserId : null,
      };
    });
  }

  function submit(event: React.FormEvent): void {
    event.preventDefault();

    if (!draft.name.trim()) {
      setError('A team needs a name.');

      return;
    }

    setError(null);

    const body = {
      name: draft.name.trim(),
      description: draft.description.trim() || null,
      plannedSize: draft.plannedSize ? Number(draft.plannedSize) : null,
      memberIds: draft.memberIds,
      leadUserId: draft.leadUserId,
    };

    const onError = (cause: unknown): void => {
      const message = cause instanceof ApiError ? cause.message : 'Could not save that team.';
      setError(message);
      toast.error('Team not saved', { description: message });
    };
    const onSuccess = (): void => {
      toast.success(team ? `${body.name} updated` : `${body.name} created`);
      onClose();
    };

    if (team) {
      update.mutate({ id: team.id, ...body, isActive: draft.isActive }, { onError, onSuccess });
    } else {
      create.mutate(body, { onError, onSuccess });
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={team ? `Edit ${team.name}` : 'New team'}
      description="The lead decides their team’s leave. Their own requests go to HR."
      footer={
        <div className="flex flex-wrap justify-end gap-3">
          <Button type="button" variant="ghost" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" form="team-form" disabled={saving}>
            {saving ? 'Saving…' : team ? 'Save changes' : 'Create team'}
          </Button>
        </div>
      }
    >
      <form id="team-form" onSubmit={submit} className="flex flex-col gap-5">
        <div className="grid gap-5 sm:grid-cols-2">
          <Field label="Team name" required>
            {(props) => (
              <Input
                {...props}
                value={draft.name}
                maxLength={100}
                onChange={(event) => {
                  setDraft((current) => ({ ...current, name: event.target.value }));
                }}
              />
            )}
          </Field>

          <Field label="Planned size" hint="Shown against the real count. Never enforced.">
            {(props) => (
              <Input
                {...props}
                type="number"
                min={1}
                max={500}
                value={draft.plannedSize}
                onChange={(event) => {
                  setDraft((current) => ({ ...current, plannedSize: event.target.value }));
                }}
              />
            )}
          </Field>
        </div>

        <Field label="Description">
          {(props) => (
            <Textarea
              {...props}
              rows={2}
              maxLength={500}
              value={draft.description}
              onChange={(event) => {
                setDraft((current) => ({ ...current, description: event.target.value }));
              }}
            />
          )}
        </Field>

        <fieldset className="flex flex-col gap-2">
          <legend className="text-sm font-semibold text-ink-800">
            Members{' '}
            <span className="font-normal text-ink-400">
              ({draft.memberIds.length}
              {draft.plannedSize ? ` / ${draft.plannedSize}` : ''})
            </span>
          </legend>

          {candidates.length === 0 ? (
            <p className="rounded-xl border border-dashed border-line-300 px-4 py-6 text-center text-sm text-ink-400">
              {unassigned.isPending
                ? 'Loading people…'
                : 'Everybody is already in a team. Remove somebody from theirs to move them here.'}
            </p>
          ) : (
            <ul className="max-h-64 overflow-y-auto rounded-xl border border-line-300">
              {candidates.map((person) => {
                const checked = draft.memberIds.includes(person.id);

                return (
                  <li key={person.id} className="border-b border-line-300 last:border-b-0">
                    <label
                      className={cn(
                        'flex cursor-pointer items-center gap-3 px-4 py-2.5 hover:bg-ink-50',
                        checked && 'bg-brand-50',
                      )}
                    >
                      <input
                        type="checkbox"
                        className="size-4 accent-brand-500"
                        checked={checked}
                        onChange={() => {
                          toggle(person.id);
                        }}
                      />
                      <Avatar
                        name={person.fullName}
                        src={person.avatarUrl ?? undefined}
                        size={28}
                      />
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-semibold text-ink-800">
                          {person.fullName}
                        </span>
                        <span className="block truncate text-xs text-ink-400">
                          {person.designation ?? person.department ?? '—'}
                        </span>
                      </span>
                    </label>
                  </li>
                );
              })}
            </ul>
          )}
        </fieldset>

        <Field
          label="Team lead"
          hint="Their team’s leave requests come to them. Their own go to HR."
        >
          {(props) => (
            <Select
              {...props}
              value={draft.leadUserId ?? ''}
              placeholder="No lead — HR decides this team’s leave"
              options={chosen.map((person) => ({ value: person.id, label: person.fullName }))}
              onChange={(event) => {
                setDraft((current) => ({ ...current, leadUserId: event.target.value || null }));
              }}
            />
          )}
        </Field>

        {team ? (
          <div className="flex items-start justify-between gap-4 rounded-xl border border-line-300 px-4 py-3">
            <span className="min-w-0">
              <span className="block text-sm font-semibold text-ink-800">Team is in use</span>
              <span className="block text-xs text-ink-400">
                Switching it off returns its members’ leave to HR. Nobody is moved out.
              </span>
            </span>
            <Switch
              label="Team is in use"
              checked={draft.isActive}
              onChange={(isActive) => {
                setDraft((current) => ({ ...current, isActive }));
              }}
            />
          </div>
        ) : null}

        {error ? (
          <p role="alert" className="text-sm font-semibold text-danger-500">
            {error}
          </p>
        ) : null}
      </form>
    </Modal>
  );
}
