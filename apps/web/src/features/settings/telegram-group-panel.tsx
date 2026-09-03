import type { ReminderSettings } from '@repo/types';
import { useState } from 'react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useToast } from '@/components/ui/toast-context';
import { useDisconnectTelegramGroup, useTelegramGroupLink } from '@/data/queries';
import { ApiError } from '@/lib/api-client';

export interface TelegramGroupPanelProps {
  settings: ReminderSettings;
  /** Administrators only: the group is where the whole organisation reads who arrived. */
  canEdit: boolean;
}

/**
 * The group that clock-ins and clock-outs are announced in.
 *
 * The two-step exchange is Telegram's, not a choice made here: a bot is only ever told which
 * chat it is in by somebody messaging it there, so the group has to identify itself. The
 * `?startgroup=` link does that and the joining at once -- Telegram asks which group, adds
 * the bot, and delivers the command -- and the pasteable command covers the case the link
 * cannot, which is a bot that is already a member.
 *
 * The connected chat is named rather than shown as an id, because an id is an address and
 * nobody would recognise their own office group from one.
 */
export function TelegramGroupPanel({
  canEdit,
  settings,
}: TelegramGroupPanelProps): React.JSX.Element {
  const link = useTelegramGroupLink();
  const disconnect = useDisconnectTelegramGroup();
  const toast = useToast();
  const [command, setCommand] = useState<string | null>(null);

  async function connect(): Promise<void> {
    try {
      const created = await link.mutateAsync();
      setCommand(created.command);
      window.open(created.url, '_blank', 'noopener,noreferrer');
    } catch (cause) {
      const message =
        cause instanceof ApiError ? cause.message : 'Could not start connecting a group.';
      toast.error('Not connected', { description: message });
    }
  }

  async function remove(): Promise<void> {
    try {
      await disconnect.mutateAsync();
      setCommand(null);
      toast.success('Group disconnected', { description: 'Clock-ins will not be posted there.' });
    } catch (cause) {
      const message = cause instanceof ApiError ? cause.message : 'Could not disconnect the group.';
      toast.error('Not disconnected', { description: message });
    }
  }

  return (
    <div className="flex flex-col gap-4 rounded-xl border border-line-300 bg-surface-subtle px-4 py-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-ink-800">
            Group feed
            {settings.telegramGroupTitle ? (
              <Badge tone="success">Connected</Badge>
            ) : (
              <Badge tone="neutral">Not connected</Badge>
            )}
          </p>
          <p className="mt-1 max-w-prose text-sm text-ink-500">
            {settings.telegramGroupTitle
              ? `Clock-ins and clock-outs are posted to ${settings.telegramGroupTitle}, naming the person and the time.`
              : 'Post every clock-in and clock-out to one Telegram group, naming the person and the time. Optional — leave it disconnected and only the person themselves is messaged.'}
          </p>
        </div>

        {canEdit ? (
          <div className="flex w-full shrink-0 flex-col gap-2 sm:w-auto sm:flex-row sm:flex-wrap">
            <Button
              variant="secondary"
              className="w-full rounded-lg sm:w-auto"
              disabled={link.isPending || !settings.telegramConfigured}
              onClick={() => void connect()}
            >
              {settings.telegramGroupTitle ? 'Connect another group' : 'Connect a group'}
            </Button>
            {settings.telegramGroupTitle ? (
              <Button
                variant="secondary"
                className="w-full rounded-lg sm:w-auto"
                disabled={disconnect.isPending}
                onClick={() => void remove()}
              >
                Disconnect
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
          {/*
            The fallback, and it is needed more often than it looks: `?startgroup=` does not
            re-add a bot that is already in the group, so for those the link appears to do
            nothing and this command is the way through.

            On its own line and breaking anywhere, because it is a single unbroken
            thirty-nine-character token: inline, it ran off the side of a phone and took the
            panel's width with it. `select-all` because the next thing anybody does with it
            is copy it into Telegram, and selecting half a wrapped token by dragging is
            precisely the fiddly thing a phone is worst at.
          */}
          <p>If the bot is already in the group, send this message there instead:</p>
          <code className="block rounded-md bg-white/70 px-2.5 py-1.5 font-semibold break-all select-all">
            {command}
          </code>
        </div>
      ) : null}

      {settings.telegramGroupTitle ? (
        <p className="text-xs leading-relaxed text-ink-400">
          The group is told who arrived and when — never how late anybody was. Lateness stays with
          HR and on the employee&rsquo;s own card, which is where it means something rather than
          being a running commentary in front of colleagues. Sending <strong>/stop</strong> in the
          group does the same as disconnecting here.
        </p>
      ) : null}
    </div>
  );
}
