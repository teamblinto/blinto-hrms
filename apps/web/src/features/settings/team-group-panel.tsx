import type { ReminderSettings } from '@repo/types';
import { type FormEvent, useState } from 'react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { useToast } from '@/components/ui/toast-context';
import {
  useConnectTelegramTeamGroup,
  useDisconnectTelegramTeamGroup,
  useInviteEveryoneToTeamGroup,
  useTeamGroupHealth,
  useTelegramTeamGroupLink,
} from '@/data/queries';
import { ApiError } from '@/lib/api-client';

export interface TeamGroupPanelProps {
  settings: ReminderSettings;
  /** Administrators only: this decides who the bot lets into a chat. */
  canEdit: boolean;
}

/**
 * The team group: the one Telegram chat every employee is invited into.
 *
 * Different from the feeds above it in one way that matters: nothing is posted here. The bot
 * sends each employee who connects Telegram a personal join-request link and approves the
 * request from their own account only -- so it needs to be an administrator of the group with
 * the right to invite users, and the panel checks that with Telegram rather than assuming.
 *
 * Until it is ready, nobody is sent anything; once it is, "Invite everyone" reaches the
 * people who connected before.
 */
export function TeamGroupPanel({ canEdit, settings }: TeamGroupPanelProps): React.JSX.Element {
  const connected = settings.telegramTeamGroupTitle;
  const link = useTelegramTeamGroupLink();
  const connectById = useConnectTelegramTeamGroup();
  const disconnect = useDisconnectTelegramTeamGroup();
  const inviteEveryone = useInviteEveryoneToTeamGroup();
  const health = useTeamGroupHealth(canEdit && Boolean(connected));
  const toast = useToast();
  const [command, setCommand] = useState<string | null>(null);
  const [chatId, setChatId] = useState('');

  function failure(title: string, cause: unknown, fallback: string): void {
    toast.error(title, { description: cause instanceof ApiError ? cause.message : fallback });
  }

  async function start(): Promise<void> {
    try {
      const created = await link.mutateAsync();
      setCommand(created.command);
      window.open(created.url, '_blank', 'noopener,noreferrer');
    } catch (cause) {
      failure('Not connected', cause, 'Could not start connecting the team group.');
    }
  }

  async function connect(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();

    try {
      const updated = await connectById.mutateAsync(chatId.trim());
      setChatId('');
      toast.success('Team group connected', {
        description: `Employees will be invited to ${updated.telegramTeamGroupTitle ?? 'that group'}.`,
      });
    } catch (cause) {
      failure('Not connected', cause, 'Could not connect that chat.');
    }
  }

  async function remove(): Promise<void> {
    try {
      await disconnect.mutateAsync();
      setCommand(null);
      toast.success('Team group disconnected', {
        description: 'Nobody new is invited, and links already sent stop working.',
      });
    } catch (cause) {
      failure('Not disconnected', cause, 'Could not disconnect the team group.');
    }
  }

  async function invite(): Promise<void> {
    try {
      const result = await inviteEveryone.mutateAsync();
      toast.success('Invites sent', {
        description: `${String(result.invited)} invited, ${String(result.alreadyMembers)} already in the group${
          result.failed > 0 ? `, ${String(result.failed)} could not be sent` : ''
        }.`,
      });
    } catch (cause) {
      failure('Invites not sent', cause, 'Could not send the invites.');
    }
  }

  return (
    <div className="flex flex-col gap-4 rounded-xl border border-line-300 bg-surface-subtle px-4 py-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-ink-800">
            Team group
            {connected ? (
              <Badge tone="success">Connected</Badge>
            ) : (
              <Badge tone="neutral">Not connected</Badge>
            )}
          </p>
          <p className="mt-1 max-w-prose text-sm text-ink-500">
            {connected
              ? `Everybody who connects Telegram is sent a personal link to join ${connected}, and the bot approves their request.`
              : 'Invite every employee into one Telegram group. Each gets a personal link when they connect Telegram, and the bot lets in their own account only. Nothing is ever posted there.'}
          </p>
        </div>

        {canEdit ? (
          <div className="flex w-full shrink-0 flex-col gap-2 sm:w-auto sm:flex-row sm:flex-wrap">
            <Button
              variant="secondary"
              className="w-full rounded-lg sm:w-auto"
              disabled={link.isPending || !settings.telegramConfigured}
              onClick={() => void start()}
            >
              {connected ? 'Change the team group' : 'Connect the team group'}
            </Button>
            {connected ? (
              <Button
                variant="secondary"
                className="w-full rounded-lg sm:w-auto"
                disabled={disconnect.isPending}
                onClick={() => void remove()}
              >
                Disconnect the team group
              </Button>
            ) : null}
          </div>
        ) : null}
      </div>

      {command ? (
        <div className="flex flex-col gap-2 rounded-lg bg-brand-50 px-4 py-3 text-sm text-brand-650">
          <p>
            Telegram should have opened, asking which group to add the bot to. Pick the group and
            confirm — it will say so in the chat.
          </p>
          <p>If the bot is already in the group, send this message there instead:</p>
          <code className="block rounded-md bg-white/70 px-2.5 py-1.5 font-semibold break-all select-all">
            {command}
          </code>
        </div>
      ) : null}

      {connected && canEdit ? (
        <div className="flex flex-col gap-3 border-t border-line-300 pt-4">
          {health.isPending ? (
            <p role="status" className="text-sm text-ink-400">
              Checking the bot’s rights in the group…
            </p>
          ) : health.data?.ready ? (
            <p className="rounded-lg bg-success-50 px-4 py-3 text-sm text-ink-700 ring-1 ring-success-500/25">
              Ready. The bot is an administrator of {connected} and may invite users.
            </p>
          ) : (
            <p
              role="alert"
              className="rounded-lg bg-warning-50 px-4 py-3 text-sm text-warning-600 ring-1 ring-warning-500/25"
            >
              Not ready: {health.data?.problem ?? 'Telegram could not be asked. Try again.'} Until
              this is fixed, nobody is sent a link.
            </p>
          )}

          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
            <Button
              variant="secondary"
              className="w-full rounded-lg sm:w-auto"
              disabled={health.isFetching}
              onClick={() => void health.refetch()}
            >
              {health.isFetching ? 'Checking…' : 'Check again'}
            </Button>
            <Button
              className="w-full rounded-lg sm:w-auto"
              disabled={!health.data?.ready || inviteEveryone.isPending}
              onClick={() => void invite()}
            >
              {inviteEveryone.isPending ? 'Sending invites…' : 'Invite everyone not in the group'}
            </Button>
          </div>
          <p className="text-xs leading-relaxed text-ink-400">
            For employees who connected Telegram before the bot could invite them. Anybody already
            in the group, or holding a live link, is skipped.
          </p>
        </div>
      ) : null}

      {canEdit ? (
        <form
          onSubmit={(event) => void connect(event)}
          className="flex flex-col gap-2 border-t border-line-300 pt-4 sm:flex-row sm:items-end"
        >
          <Field label="Or connect the team group by chat id" className="min-w-0 flex-1">
            {(props) => (
              <Input
                {...props}
                placeholder="-1001234567890"
                value={chatId}
                onChange={(event) => setChatId(event.target.value)}
                disabled={!settings.telegramConfigured}
                autoComplete="off"
                spellCheck={false}
              />
            )}
          </Field>
          <Button
            type="submit"
            variant="secondary"
            className="w-full rounded-lg sm:w-auto"
            disabled={connectById.isPending || chatId.trim().length === 0}
          >
            {/* Named for which group: the announcement panel above has a "Save chat id" too. */}
            Save team group chat id
          </Button>
        </form>
      ) : null}
    </div>
  );
}
