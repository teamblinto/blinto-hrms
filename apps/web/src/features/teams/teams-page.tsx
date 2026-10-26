import { type FormEvent, useState } from 'react';

import type { PersonSummary, Team } from '@repo/types';

import { Avatar } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Field } from '@/components/ui/field';
import { Input, Select, Textarea } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';
import { PageHeader, SectionHeading } from '@/components/ui/page-header';
import { EmptyState } from '@/components/ui/states';
import { useToast } from '@/components/ui/toast-context';
import {
  useAssignTeamMember,
  useCreateTeam,
  useDirectory,
  useRemoveTeamMember,
  useTeams,
  useUpdateTeam,
} from '@/data/queries';
import { can } from '@/features/auth/permissions';
import { useCurrentUser } from '@/features/auth/session-context';
import { ApiError } from '@/lib/api-client';

/**
 * Teams: who covers for whom.
 *
 * Teams are what leave conflicts are judged within. By default only one member of a team may
 * be on approved leave at a time, HR sees overlapping requests from one team grouped together,
 * and an employee filing leave is warned when a team-mate is already away. An employee belongs
 * to one team at a time: adding somebody to a team moves them out of any other.
 *
 * Readable by anybody who reads the organisation's leave; changing it needs `team:manage`.
 */
export function TeamsPage(): React.JSX.Element {
  const user = useCurrentUser();
  const manages = can(user, 'team:manage');
  const teams = useTeams();
  const directory = useDirectory(manages);
  const [editing, setEditing] = useState<Team | 'new' | null>(null);

  const all = teams.data ?? [];
  const teamOf = new Map<string, Team>();

  for (const team of all) {
    for (const member of team.members) {
      teamOf.set(member.id, team);
    }
  }

  const unassigned = (directory.data ?? []).filter((person) => !teamOf.has(person.id));

  return (
    <>
      <PageHeader
        title="Teams"
        description="Who covers for whom. Only one member of a team may be on approved leave at a time unless HR authorises an exception, and overlapping requests from one team are grouped for review."
        actions={manages ? <Button onClick={() => setEditing('new')}>New team</Button> : null}
      />

      {teams.isPending ? (
        <p role="status" className="py-10 text-center text-sm text-ink-400">
          Loading…
        </p>
      ) : all.length === 0 ? (
        <Card className="p-6">
          <EmptyState
            title="No teams yet"
            description="Create a team and add its members. Until an employee is in a team, no team capacity rule applies to their leave."
          />
        </Card>
      ) : (
        <div className="grid gap-5 lg:grid-cols-2">
          {all.map((team) => (
            <TeamCard
              key={team.id}
              team={team}
              manages={manages}
              people={directory.data ?? []}
              teamOf={teamOf}
              onEdit={() => setEditing(team)}
            />
          ))}
        </div>
      )}

      {manages && unassigned.length > 0 ? (
        <Card className="flex flex-col gap-3 p-5 sm:p-6">
          <SectionHeading
            title={`Not in a team (${String(unassigned.length)})`}
            description="No team capacity rule applies to their leave until they are added to one."
          />
          <ul className="flex flex-wrap gap-2">
            {unassigned.map((person) => (
              <li
                key={person.id}
                className="rounded-full bg-surface-subtle px-3 py-1 text-sm text-ink-700"
              >
                {person.fullName}
              </li>
            ))}
          </ul>
        </Card>
      ) : null}

      {editing ? (
        <TeamDialog team={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />
      ) : null}
    </>
  );
}

function TeamCard({
  manages,
  onEdit,
  people,
  team,
  teamOf,
}: {
  manages: boolean;
  onEdit: () => void;
  people: PersonSummary[];
  team: Team;
  teamOf: ReadonlyMap<string, Team>;
}): React.JSX.Element {
  const assign = useAssignTeamMember();
  const remove = useRemoveTeamMember();
  const toast = useToast();
  const [adding, setAdding] = useState('');
  const memberIds = new Set(team.members.map((member) => member.id));
  const candidates = people
    .filter((person) => !memberIds.has(person.id))
    .map((person) => {
      const current = teamOf.get(person.id);

      return {
        value: person.id,
        label: current ? `${person.fullName} (moves from ${current.name})` : person.fullName,
      };
    });
  const busy = assign.isPending || remove.isPending;

  function add(): void {
    if (!adding) {
      return;
    }

    const person = people.find((candidate) => candidate.id === adding);
    const from = teamOf.get(adding);

    assign.mutate(
      { teamId: team.id, userId: adding },
      {
        onSuccess: () => {
          setAdding('');
          toast.success(`${person?.fullName ?? 'Employee'} added to ${team.name}`, {
            description: from
              ? `Moved from ${from.name}: an employee is in one team at a time. Team conflicts update straight away.`
              : 'Their leave now counts towards this team’s capacity.',
          });
        },
        onError: (cause) => {
          toast.error('Not added', {
            description: cause instanceof ApiError ? cause.message : 'Could not add them.',
          });
        },
      },
    );
  }

  function drop(member: PersonSummary): void {
    remove.mutate(
      { teamId: team.id, userId: member.id },
      {
        onSuccess: () => {
          toast.success(`${member.fullName} removed from ${team.name}`, {
            description:
              'No team capacity rule applies to their leave until they join another team.',
          });
        },
        onError: (cause) => {
          toast.error('Not removed', {
            description: cause instanceof ApiError ? cause.message : 'Could not remove them.',
          });
        },
      },
    );
  }

  return (
    <Card className="flex flex-col gap-4 p-5 sm:p-6" data-testid={`team-${team.name}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="flex flex-wrap items-center gap-2 font-display text-xl font-semibold text-ink-900">
            {team.name}
            {team.isActive ? null : <Badge tone="neutral">Inactive</Badge>}
          </h2>
          <p className="mt-1 text-sm text-ink-500">
            {team.description ??
              `${String(team.memberCount)} ${team.memberCount === 1 ? 'member' : 'members'}`}
          </p>
        </div>
        {manages ? (
          <Button variant="secondary" size="sm" onClick={onEdit}>
            Edit
          </Button>
        ) : null}
      </div>

      {team.members.length === 0 ? (
        <p className="text-sm text-ink-400">No members yet.</p>
      ) : (
        <ul className="flex flex-col divide-y divide-line-300 rounded-xl border border-line-300">
          {team.members.map((member) => (
            <li key={member.id} className="flex items-center justify-between gap-3 px-3 py-2">
              <span className="flex min-w-0 items-center gap-2.5">
                <Avatar name={member.fullName} src={member.avatarUrl ?? undefined} size={28} />
                <span className="min-w-0">
                  <span className="block truncate text-sm font-semibold text-ink-800">
                    {member.fullName}
                  </span>
                  <span className="block truncate text-xs text-ink-400">
                    {member.designation ?? member.department ?? 'Employee'}
                  </span>
                </span>
              </span>
              {manages ? (
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={busy}
                  onClick={() => drop(member)}
                  aria-label={`Remove ${member.fullName} from ${team.name}`}
                >
                  Remove
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      )}

      {manages && team.isActive ? (
        <div className="flex flex-wrap items-end gap-2">
          <div className="min-w-0 flex-1">
            <Field label="Add a member">
              {(props) => (
                <Select
                  {...props}
                  placeholder="Choose an employee"
                  options={candidates}
                  value={adding}
                  onChange={(event) => setAdding(event.target.value)}
                />
              )}
            </Field>
          </div>
          <Button disabled={!adding || busy} onClick={add}>
            {assign.isPending ? 'Adding…' : 'Add'}
          </Button>
        </div>
      ) : null}
    </Card>
  );
}

function TeamDialog({
  onClose,
  team,
}: {
  onClose: () => void;
  team: Team | null;
}): React.JSX.Element {
  const create = useCreateTeam();
  const update = useUpdateTeam();
  const toast = useToast();
  const [name, setName] = useState(team?.name ?? '');
  const [description, setDescription] = useState(team?.description ?? '');
  const [isActive, setIsActive] = useState(team?.isActive ?? true);
  const [error, setError] = useState<string | null>(null);
  const busy = create.isPending || update.isPending;

  async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setError(null);

    try {
      if (team) {
        await update.mutateAsync({
          id: team.id,
          name: name.trim(),
          description: description.trim() || null,
          isActive,
        });
        toast.success('Team updated');
      } else {
        await create.mutateAsync({ name: name.trim(), description: description.trim() || null });
        toast.success('Team created', { description: 'Add its members from the team card.' });
      }

      onClose();
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.message : 'Could not save the team.');
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      size="sm"
      title={team ? `Edit ${team.name}` : 'New team'}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button type="submit" form="team-form" disabled={busy || !name.trim()}>
            {busy ? 'Saving…' : 'Save'}
          </Button>
        </>
      }
    >
      <form id="team-form" className="flex flex-col gap-4" onSubmit={(event) => void submit(event)}>
        {error ? (
          <p role="alert" className="rounded-lg bg-danger-50 px-4 py-3 text-sm text-danger-700">
            {error}
          </p>
        ) : null}
        <Field label="Name" required>
          {(props) => (
            <Input
              {...props}
              required
              maxLength={100}
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          )}
        </Field>
        <Field label="Description">
          {(props) => (
            <Textarea
              {...props}
              rows={2}
              maxLength={500}
              value={description}
              onChange={(event) => setDescription(event.target.value)}
            />
          )}
        </Field>
        {team ? (
          <label className="flex items-center gap-2 text-sm text-ink-800">
            <input
              type="checkbox"
              className="size-4 accent-brand-500"
              checked={isActive}
              onChange={(event) => setIsActive(event.target.checked)}
            />
            Active — an inactive team imposes no capacity rule and accepts no new members
          </label>
        ) : null}
      </form>
    </Modal>
  );
}
