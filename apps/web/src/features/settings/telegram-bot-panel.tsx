import type { ReminderSettings } from '@repo/types';
import { useState } from 'react';

import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { PasswordInput } from '@/components/ui/password-input';
import { useToast } from '@/components/ui/toast-context';
import { useSetTelegramToken } from '@/data/queries';
import { ApiError } from '@/lib/api-client';

import { SaveError } from './settings-shared';

export interface TelegramBotPanelProps {
  settings: ReminderSettings;
  /** Administrators only. HR sees the state of the bot but cannot change the credential. */
  canEdit: boolean;
}

/**
 * The bot behind the reminders, and where an administrator puts its token.
 *
 * Here rather than in an environment variable because adding a bot should not require shell
 * access to a host and a restart -- that put a feature nobody in the organisation could
 * switch on behind whoever owned the deployment. Here rather than on the HR side of this tab
 * because the token can send as the bot to every employee who has connected a chat, which
 * makes it a credential and not a preference.
 *
 * The token is never read back. No endpoint returns it, so this shows which bot is connected
 * and offers to replace or remove it; it cannot show what is stored, and pretending
 * otherwise -- an input pre-filled with dots -- would suggest the value could be recovered.
 */
export function TelegramBotPanel({ canEdit, settings }: TelegramBotPanelProps): React.JSX.Element {
  const save = useSetTelegramToken();
  const toast = useToast();
  const [token, setToken] = useState('');
  const [error, setError] = useState<string | null>(null);
  /** Open on its own once there is no bot, since that is the one thing left to do. */
  const [editing, setEditing] = useState(false);

  async function submit(next: string): Promise<void> {
    setError(null);

    try {
      await save.mutateAsync(next);
      setToken('');
      setEditing(false);
      toast.success(next ? 'Telegram bot connected' : 'Telegram bot removed', {
        description: next
          ? 'Employees can now connect their own Telegram from their profile.'
          : 'No reminders will be sent until another bot is added.',
      });
    } catch (cause) {
      const message =
        cause instanceof ApiError ? cause.message : 'Could not save the Telegram token.';
      setError(message);
      toast.error('Not saved', { description: message });
    }
  }

  const showForm = editing || !settings.telegramConfigured;

  return (
    <div className="flex flex-col gap-4 rounded-xl border border-line-300 bg-surface-subtle px-4 py-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-ink-800">Telegram bot</p>
          <p className="mt-1 max-w-prose text-sm text-ink-500">
            {settings.telegramConfigured
              ? settings.telegramBotUsername
                ? `Reminders are sent by @${settings.telegramBotUsername}. That is the bot employees connect to from their profile.`
                : 'A token is saved, but Telegram has not answered with the bot name yet.'
              : 'No bot yet. Create one in Telegram with @BotFather and paste its token here.'}
          </p>
        </div>

        {canEdit && settings.telegramConfigured && !editing ? (
          <div className="flex shrink-0 flex-wrap gap-2">
            <Button
              variant="secondary"
              className="rounded-lg"
              onClick={() => {
                setEditing(true);
              }}
            >
              Replace token
            </Button>
            {/*
              Only a token saved here can be removed. One that lives in the server's
              environment is not an administrator's to delete from a browser, and a button
              that silently did nothing would be worse than its absence.
            */}
            {settings.telegramTokenManaged ? (
              <Button
                variant="secondary"
                className="rounded-lg"
                disabled={save.isPending}
                onClick={() => void submit('')}
              >
                Remove
              </Button>
            ) : null}
          </div>
        ) : null}
      </div>

      {!settings.telegramConfigured && !canEdit ? (
        // HR can see that this is why nothing is sending, and who to ask. Hiding it would
        // leave them looking at reminders that are on and silent with no explanation.
        <p className="text-sm text-ink-500">Only an administrator can add the bot token.</p>
      ) : null}

      {settings.telegramConfigured && !settings.telegramTokenManaged ? (
        <p className="text-xs text-ink-400">
          This token comes from the server&rsquo;s <code>TELEGRAM_BOT_TOKEN</code>. Saving one here
          replaces it for this organisation.
        </p>
      ) : null}

      {canEdit && showForm ? (
        <form
          className="flex flex-col gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            void submit(token.trim());
          }}
        >
          <Field
            label="Bot token"
            hint="From @BotFather in Telegram: send /newbot, then paste what it replies with. It is checked with Telegram before being saved."
          >
            {(props) => (
              <PasswordInput
                {...props}
                autoComplete="off"
                placeholder="8123456789:AAFq7mK-…"
                value={token}
                onChange={(event) => {
                  setToken(event.target.value);
                }}
              />
            )}
          </Field>

          <SaveError message={error} />

          <div className="flex flex-wrap justify-end gap-3">
            {settings.telegramConfigured ? (
              <Button
                variant="secondary"
                type="button"
                disabled={save.isPending}
                onClick={() => {
                  setEditing(false);
                  setToken('');
                  setError(null);
                }}
              >
                Cancel
              </Button>
            ) : null}
            <Button type="submit" disabled={token.trim().length === 0 || save.isPending}>
              {save.isPending ? 'Checking with Telegram…' : 'Save token'}
            </Button>
          </div>
        </form>
      ) : null}
    </div>
  );
}
