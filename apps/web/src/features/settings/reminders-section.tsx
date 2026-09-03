import { useState } from 'react';

import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { useToast } from '@/components/ui/toast-context';
import { useReminderSettings, useUpdateReminderSettings } from '@/data/queries';
import { ApiError } from '@/lib/api-client';

import { SaveError, SettingsPanel } from './settings-shared';
import { TelegramBotPanel } from './telegram-bot-panel';

export interface RemindersSectionProps {
  /** HR and administrators: the two waits, and the switch. */
  canEdit: boolean;
  /** Administrators only: the bot token, which is a credential rather than a preference. */
  canEditToken: boolean;
}

/**
 * When the shift reminders go out.
 *
 * Two numbers and a switch, and the shift times are deliberately not among them: those
 * belong to the attendance policy on the tab beside this one, which is already the answer to
 * "when does the working day start" for lateness and for classification. Reminders read that
 * same policy per person per day, so moving a shift moves its reminders with it and an
 * organisation running two shifts needs nothing extra here. What is configurable is only
 * what the policy has no opinion about: how long to wait before chasing somebody.
 */
export function RemindersSection({
  canEdit,
  canEditToken,
}: RemindersSectionProps): React.JSX.Element {
  const reminders = useReminderSettings();
  const update = useUpdateReminderSettings();
  const toast = useToast();
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState<{ clockIn: string; clockOut: string } | null>(null);

  const settings = reminders.data;

  if (reminders.isPending || !settings) {
    return (
      <SettingsPanel title="Reminders" description="When the shift reminders go out.">
        <p role="status" className="py-6 text-center text-sm text-ink-400">
          Loading…
        </p>
      </SettingsPanel>
    );
  }

  const form = draft ?? {
    clockIn: String(settings.clockInReminderMinutes),
    clockOut: String(settings.clockOutReminderMinutes),
  };
  const patch = (changes: Partial<typeof form>): void => {
    setDraft({ ...form, ...changes });
  };
  const changed =
    Number(form.clockIn) !== settings.clockInReminderMinutes ||
    Number(form.clockOut) !== settings.clockOutReminderMinutes;

  async function save(changes: {
    enabled?: boolean;
    clockInReminderMinutes?: number;
    clockOutReminderMinutes?: number;
  }): Promise<void> {
    setError(null);

    try {
      await update.mutateAsync(changes);
      setDraft(null);
      toast.success('Reminders updated');
    } catch (cause) {
      const message = cause instanceof ApiError ? cause.message : 'Could not save those changes.';
      setError(message);
      toast.error('Not saved', { description: message });
    }
  }

  return (
    <SettingsPanel
      title="Reminders"
      description="Telegram messages when a shift starts and ends, and a nudge for anyone who has not clocked in or out. Nothing is sent on a day off, on a holiday, or to somebody on approved leave."
      readOnlyNote={
        canEdit ? undefined : 'Only HR and administrators can change when reminders go out.'
      }
      action={
        canEdit ? (
          <Button
            variant={settings.enabled ? 'secondary' : 'primary'}
            className="rounded-lg"
            disabled={update.isPending}
            onClick={() => void save({ enabled: !settings.enabled })}
          >
            {settings.enabled ? 'Turn reminders off' : 'Turn reminders on'}
          </Button>
        ) : undefined
      }
    >
      {/*
        Switched off and unable to send are different states, and the distinction is the
        whole reason `telegramConfigured` is published. A switch reading "on" above a channel
        with no bot behind it is a screen that lies, and the first anybody would learn of it
        is that the reminders never arrived.
      */}
      {settings.telegramConfigured ? null : (
        <p className="rounded-xl border border-warning-100 bg-warning-50 px-4 py-3 text-sm text-warning-900">
          No Telegram bot is set up yet, so nothing can be sent.{' '}
          {canEditToken
            ? 'Add one below and reminders start working immediately — no restart, and nothing to change on the server.'
            : 'An administrator can add one from this screen.'}
        </p>
      )}

      <TelegramBotPanel settings={settings} canEdit={canEditToken} />

      <p
        className={
          settings.enabled
            ? 'rounded-xl border border-line-300 bg-surface-subtle px-4 py-3 text-sm text-ink-600'
            : 'rounded-xl border border-line-300 bg-surface-subtle px-4 py-3 text-sm text-ink-400'
        }
      >
        {settings.enabled
          ? 'Reminders are on. Employees receive them once they connect Telegram from their own profile — nobody is messaged before that.'
          : 'Reminders are off. Nothing is sent to anyone, whether or not they have connected Telegram.'}
      </p>

      <div className="grid gap-6 md:grid-cols-2">
        <Field
          label="Chase a missing clock-in after"
          hint="Minutes after the shift starts. Somebody who clocked in during this time is not chased."
        >
          {(props) => (
            <Input
              {...props}
              type="number"
              min={1}
              max={240}
              step={1}
              disabled={!canEdit}
              value={form.clockIn}
              onChange={(event) => {
                patch({ clockIn: event.target.value });
              }}
            />
          )}
        </Field>

        <Field
          label="Chase a missing clock-out after"
          hint="Minutes after the shift ends, for a session still open."
        >
          {(props) => (
            <Input
              {...props}
              type="number"
              min={1}
              max={240}
              step={1}
              disabled={!canEdit}
              value={form.clockOut}
              onChange={(event) => {
                patch({ clockOut: event.target.value });
              }}
            />
          )}
        </Field>
      </div>

      <SaveError message={error} />

      {canEdit ? (
        <div className="flex flex-wrap justify-end gap-3">
          <Button
            variant="secondary"
            disabled={!changed || update.isPending}
            onClick={() => {
              setDraft(null);
            }}
          >
            Cancel
          </Button>
          <Button
            disabled={!changed || update.isPending}
            onClick={() =>
              void save({
                clockInReminderMinutes: Number(form.clockIn),
                clockOutReminderMinutes: Number(form.clockOut),
              })
            }
          >
            {update.isPending ? 'Saving…' : 'Save changes'}
          </Button>
        </div>
      ) : null}
    </SettingsPanel>
  );
}
