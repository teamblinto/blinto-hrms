import { useState } from 'react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useToast } from '@/components/ui/toast-context';
import { useConnectTelegram, useDisconnectTelegram, useReminderSettings } from '@/data/queries';
import { useCurrentUser, useSession } from '@/features/auth/session-context';
import { ApiError } from '@/lib/api-client';

/**
 * Shift reminders on Telegram: connect, disconnect, and what will actually be sent.
 *
 * The list of what arrives is not decoration. This asks somebody to point a messaging app at
 * their employer, and "Connect Telegram" alone does not say whether that means four messages
 * a day or forty, or whether it will happen on a Saturday. Saying it plainly before they
 * press anything is the difference between a feature people keep and one they mute.
 *
 * Connecting is deliberately a two-step exchange rather than a button that claims to have
 * done something. The application has no way to reach a Telegram account it has never been
 * messaged from -- that is Telegram's design -- so the link opens the bot, and the chat is
 * connected only once the person presses Start there.
 */
export function TelegramSection(): React.JSX.Element {
  const user = useCurrentUser();
  const { reload } = useSession();
  const reminders = useReminderSettings();
  const connect = useConnectTelegram();
  const disconnect = useDisconnectTelegram();
  const toast = useToast();
  /** The link most recently minted, kept so the button can become "I have pressed Start". */
  const [pending, setPending] = useState<string | null>(null);

  const settings = reminders.data;
  const unavailable = settings ? !settings.telegramConfigured : false;

  async function handleConnect(): Promise<void> {
    try {
      const link = await connect.mutateAsync();
      setPending(link.url);
      /*
       * Opened in a new tab rather than navigating away.
       *
       * On a phone this hands over to the Telegram app and the browser stays where it was,
       * so coming back finds the page still here with the confirm button on it. Navigating
       * would lose the page behind an app switch.
       */
      window.open(link.url, '_blank', 'noopener,noreferrer');
    } catch (cause) {
      const message =
        cause instanceof ApiError ? cause.message : 'Could not start connecting Telegram.';
      toast.error('Not connected', { description: message });
    }
  }

  async function handleConfirm(): Promise<void> {
    // The bot has already written the chat id by the time somebody presses this; re-reading
    // the session is what moves the card from "waiting" to "connected".
    await reload();
    setPending(null);
  }

  async function handleDisconnect(): Promise<void> {
    try {
      await disconnect.mutateAsync();
      await reload();
      toast.success('Telegram disconnected', {
        description: 'Shift reminders will stop arriving there.',
      });
    } catch (cause) {
      const message = cause instanceof ApiError ? cause.message : 'Could not disconnect Telegram.';
      toast.error('Not disconnected', { description: message });
    }
  }

  return (
    <section className="flex flex-col gap-4 border-t border-line-300 px-6 py-8">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-base font-semibold text-ink-800">
            Shift reminders
            {user.telegramLinked ? (
              <Badge tone="success">Connected</Badge>
            ) : (
              <Badge tone="neutral">Not connected</Badge>
            )}
          </h2>
          <p className="mt-1 text-sm text-ink-500">
            {user.telegramLinked
              ? `Reminders go to your Telegram${user.telegramUsername ? ` account @${user.telegramUsername}` : ''}.`
              : 'Get a message on Telegram when your shift starts and ends, and a nudge if you forget to clock in or out.'}
          </p>
        </div>

        {user.telegramLinked ? (
          <Button
            variant="secondary"
            onClick={() => void handleDisconnect()}
            disabled={disconnect.isPending}
          >
            {disconnect.isPending ? 'Disconnecting…' : 'Disconnect'}
          </Button>
        ) : pending ? (
          // The second half of the exchange. Pressing Start in Telegram is what connects the
          // chat; this only re-reads the session so the card can catch up with it.
          <Button onClick={() => void handleConfirm()}>I have pressed Start</Button>
        ) : (
          <Button onClick={() => void handleConnect()} disabled={connect.isPending || unavailable}>
            {connect.isPending ? 'Opening Telegram…' : 'Connect Telegram'}
          </Button>
        )}
      </div>

      {unavailable ? (
        // Said outright rather than left as a button that fails. Whether a bot exists is a
        // property of the deployment, and nobody on this screen can do anything about it.
        <p className="rounded-lg bg-surface-subtle px-4 py-3 text-sm text-ink-500">
          Telegram is not set up on this server yet. An administrator has to add a bot token before
          reminders can be sent.
        </p>
      ) : null}

      {settings && !settings.enabled ? (
        <p className="rounded-lg bg-warning-50 px-4 py-3 text-sm text-warning-900">
          Reminders are switched off for the whole organisation at the moment, so nothing will
          arrive even once you connect.
        </p>
      ) : null}

      {pending && !user.telegramLinked ? (
        <p className="rounded-lg bg-brand-50 px-4 py-3 text-sm text-brand-650">
          Telegram should have opened with the Blinto bot. Press <strong>Start</strong> there, then
          come back and press <strong>I have pressed Start</strong>. The link is good for fifteen
          minutes.
        </p>
      ) : null}

      <div className="rounded-xl border border-line-300 bg-surface-subtle px-4 py-3.5">
        <p className="text-xs font-semibold tracking-wide text-ink-500 uppercase">
          What you will get
        </p>
        <ul className="mt-2 flex flex-col gap-1.5 text-sm text-ink-600">
          <li>When your shift starts, so you remember to clock in.</li>
          <li>
            {settings
              ? `If you still have not clocked in ${String(settings.clockInReminderMinutes)} minutes later.`
              : 'If you still have not clocked in a while later.'}
          </li>
          <li>When your shift ends, if you are still clocked in.</li>
          <li>
            {settings
              ? `If you are still clocked in ${String(settings.clockOutReminderMinutes)} minutes after that.`
              : 'If you are still clocked in a while after that.'}
          </li>
        </ul>
        {/*
          The exclusions matter as much as the list. A reminder on a day off is the thing that
          makes somebody mute a bot, and nobody would guess from "shift reminders" alone that
          holidays and approved leave are already accounted for.
        */}
        <p className="mt-2.5 text-xs leading-relaxed text-ink-400">
          Nothing on your days off, on holidays, or while you are on approved leave. Send{' '}
          <strong>/stop</strong> to the bot at any time, which does the same thing as disconnecting
          here.
        </p>
      </div>
    </section>
  );
}
