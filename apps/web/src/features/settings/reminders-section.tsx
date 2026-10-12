import { useState } from 'react';

import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { useToast } from '@/components/ui/toast-context';
import { useReminderSettings, useUpdateReminderSettings } from '@/data/queries';
import { ApiError } from '@/lib/api-client';

import { SaveError, SettingsPanel } from './settings-shared';
import { TelegramBotPanel } from './telegram-bot-panel';
import { TelegramGroupPanel } from './telegram-group-panel';
import { TeamGroupPanel } from './team-group-panel';
import { WelcomeMessagesPanel } from './welcome-messages-panel';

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
      <SettingsPanel
        title="Telegram"
        description="The bot, its reminders, and the groups it posts to."
      >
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
    clockAlerts?: boolean;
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
      title="Telegram"
      description="Everything the bot does: shift reminders and nudges for anyone who has not clocked in or out, the clock-in, leave and announcement groups, and the team group every new employee joins. Reminders are never sent on a day off, on a holiday, or to somebody on approved leave."
      readOnlyNote={
        canEdit ? undefined : 'Only HR and administrators can change when reminders go out.'
      }
      action={
        canEdit ? (
          <Button
            variant={settings.enabled ? 'secondary' : 'primary'}
            className="w-full rounded-lg sm:w-auto"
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
      {/*
        Three groups, one bot. The clock-in room never shares a chat with the other two: it
        fills up with arrivals all morning, and a leave summary or an announcement posted
        into it would be missed by exactly the people who needed it.
      */}
      <TelegramGroupPanel settings={settings} canEdit={canEditToken} feed="attendance" />
      <TelegramGroupPanel settings={settings} canEdit={canEditToken} feed="leave" />
      <TelegramGroupPanel settings={settings} canEdit={canEditToken} feed="announcements" />
      {/*
        Not a feed: nothing is posted to the team group. It is where every employee is
        invited, so it may be any of the chats above.
      */}
      <TeamGroupPanel settings={settings} canEdit={canEditToken} />
      {/*
        Administrators only, like the bot and the groups: these words go out in the
        organisation's name. Keyed on the saved text, so saving elsewhere refreshes the boxes.
      */}
      {canEditToken ? (
        <WelcomeMessagesPanel
          key={`${settings.teamGroupWelcomeTemplate ?? ''}|${settings.teamGroupDirectWelcomeTemplate ?? ''}`}
          settings={settings}
        />
      ) : null}

      {/*
        Announcements are switched separately from reminders, because they are different
        things to an employee: a reminder tells you about your own day, an announcement tells
        the office you arrived. Turning off the nudges should not quietly turn off the
        attendance feed colleagues rely on, or the reverse.
      */}
      <div className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-line-300 bg-surface-subtle px-4 py-4">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-ink-800">Clock-in announcements</p>
          <p className="mt-1 max-w-prose text-sm text-ink-500">
            {settings.clockAlertsEnabled
              ? 'On. Each clock-in and clock-out is posted to the group, if one is connected, and confirmed to the person who clocked.'
              : 'Off. Nothing is announced when somebody clocks in or out, whatever is connected.'}
          </p>
        </div>
        {canEdit ? (
          <Button
            variant={settings.clockAlertsEnabled ? 'secondary' : 'primary'}
            className="w-full shrink-0 rounded-lg sm:w-auto"
            disabled={update.isPending}
            onClick={() => void save({ clockAlerts: !settings.clockAlertsEnabled })}
          >
            {settings.clockAlertsEnabled ? 'Turn announcements off' : 'Turn announcements on'}
          </Button>
        ) : null}
      </div>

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
        // Column-reverse on a phone so Save is the one under the thumb, a row in the
        // conventional order from `sm` up.
        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:flex-wrap sm:justify-end">
          <Button
            variant="secondary"
            className="w-full sm:w-auto"
            disabled={!changed || update.isPending}
            onClick={() => {
              setDraft(null);
            }}
          >
            Cancel
          </Button>
          <Button
            className="w-full sm:w-auto"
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
