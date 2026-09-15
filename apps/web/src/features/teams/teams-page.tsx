import { useState } from 'react';

import type { Team } from '@repo/types';

import { Avatar } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { PageHeader } from '@/components/ui/page-header';
import { useTeams } from '@/data/queries';
import { useCurrentUser } from '@/features/auth/session-context';
import { can } from '@/features/auth/permissions';

import { TeamDialog } from './team-dialog';

/**
 * The organisation chart, and the only screen that decides who approves whose leave.
 *
 * Readable by anybody signed in, because "who do I ask" is everybody's question and the answer
 * is on these cards. Only `config:teams` sees the buttons -- appointing a lead hands somebody
 * an approval queue, which is closer to a change of access than to renaming a department.
 *
 * Inactive teams are shown rather than hidden, because a team that has been switched off is
 * still routing its members to HR and somebody wondering why needs to be able to see it.
 */
export function TeamsPage(): React.JSX.Element {
  const me = useCurrentUser();
  const mayEdit = can(me, 'config:teams');
  const teams = useTeams(true);
  const [editing, setEditing] = useState<Team | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);

  function open(team: Team | null): void {
    setEditing(team);
    setDialogOpen(true);
  }

  const items = teams.data ?? [];

  return (
    <>
      <PageHeader
        title="Teams"
        description="Each team has a lead, and that lead decides their team’s leave. A lead’s own requests go to HR, as does anybody who is not in a team."
        actions={
          mayEdit ? (
            <Button
              onClick={() => {
                open(null);
              }}
            >
              New team
            </Button>
          ) : null
        }
      />

      {teams.isPending ? (
        <p role="status" className="py-10 text-center text-sm text-ink-400">
          Loading teams…
        </p>
      ) : items.length === 0 ? (
        <Card className="px-6 py-12 text-center">
          <p className="text-base font-semibold text-ink-800">No teams yet</p>
          <p className="mt-1 text-sm text-ink-400">
            Until a team exists, every leave request goes to HR — which is exactly what happens
            today.
          </p>
        </Card>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {items.map((team) => (
            <Card key={team.id} className="flex flex-col gap-4 p-5">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="truncate text-lg font-bold text-ink-800">{team.name}</h2>
                  {team.description ? (
                    <p className="mt-0.5 line-clamp-2 text-sm text-ink-400">{team.description}</p>
                  ) : null}
                </div>
                {team.isActive ? null : <Badge tone="neutral">Switched off</Badge>}
              </div>

              <div className="flex items-center gap-3 rounded-xl bg-ink-50 px-3 py-2.5">
                {team.lead ? (
                  <>
                    <Avatar
                      name={team.lead.fullName}
                      src={team.lead.avatarUrl ?? undefined}
                      size={36}
                    />
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-bold text-ink-800">
                        {team.lead.fullName}
                      </span>
                      <span className="block text-xs text-ink-400">Approves this team’s leave</span>
                    </span>
                  </>
                ) : (
                  <span className="text-sm text-ink-400">
                    <span className="font-semibold text-ink-800">No lead.</span> This team’s leave
                    goes to HR.
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-semibold text-ink-800">
                  {team.memberCount}
                  {team.plannedSize ? ` / ${team.plannedSize}` : ''}{' '}
                  <span className="font-normal text-ink-400">
                    {team.memberCount === 1 ? 'member' : 'members'}
                  </span>
                </span>
                {team.plannedSize && team.memberCount > team.plannedSize ? (
                  <Badge tone="warning">Over the planned size</Badge>
                ) : null}
              </div>

              {team.members.length > 0 ? (
                <ul className="flex flex-wrap gap-1.5">
                  {team.members.map((member) => (
                    <li key={member.id} title={member.fullName}>
                      <Avatar
                        name={member.fullName}
                        src={member.avatarUrl ?? undefined}
                        size={28}
                      />
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-ink-400">Nobody in this team yet.</p>
              )}

              {mayEdit ? (
                <Button
                  variant="secondary"
                  className="mt-auto self-start"
                  onClick={() => {
                    open(team);
                  }}
                >
                  Manage
                </Button>
              ) : null}
            </Card>
          ))}
        </div>
      )}

      {mayEdit && dialogOpen ? (
        <TeamDialog
          team={editing}
          onClose={() => {
            setDialogOpen(false);
          }}
        />
      ) : null}
    </>
  );
}
