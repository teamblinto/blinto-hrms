import { useEffect, useState } from 'react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useToast } from '@/components/ui/toast-context';
import {
  useConnectTelegram,
  useDisconnectTelegram,
  useReminderSettings,
  useTelegramLinkStatus,
} from '@/data/queries';
import { useCurrentUser, useSession } from '@/features/auth/session-context';
import { ApiError } from '@/lib/api-client';

/**
 * How long to keep watching for somebody to press Start.
 *
 * Two minutes is far longer than switching apps takes and far shorter than the fifteen the
 * link is valid for, which is the point: the watch gives up long before the link does, so
 * "we have not seen it" is followed by a button that re-checks rather than by a dead end.
 */
const WATCH_MS = 120_000;

/**
 * Shift reminders on Telegram: connect, disconnect, and what will actually be sent.
 *
 * The list of what arrives is not decoration. This asks somebody to point a messaging app at
 * their employer, and "Connect Telegram" alone does not say whether that means four messages
 * a day or forty, or whether it will happen on a Saturday. Saying it plainly before they
 * press anything is the difference between a feature people keep and one they mute.
 *
 * Connecting cannot be a single button that reports success, because the application has no
 * way to reach a Telegram account it has never been messaged from -- that is Telegram's
 * design. What it can do is notice. Pressing Start tells the bot, the bot writes the chat id,
 * and this screen watches for that to happen: no second button to press, and nothing for
 * anybody to confirm about their own actions.
 */
export function TelegramSection(): React.JSX.Element {
  const user = useCurrentUser();
  const { reload } = useSession();
  const reminders = useReminderSettings();
  const connect = useConnectTelegram();
  const disconnect = useDisconnectTelegram();
  const toast = useToast();
  /** The outstanding link, kept so "Open Telegram again" needs no new token. */
  const [pendingUrl, setPendingUrl] = useState<string | null>(null);
  const [watching, setWatching] = useState(false);
  /** Set when the watch expired without seeing anything, which offers a way forward. */
  const [unseen, setUnseen] = useState(false);

  const status = useTelegramLinkStatus(watching);
  const settings = reminders.data;
  const unavailable = settings ? !settings.telegramConfigured : false;

  /*
   * The moment the bot reports the chat, this stops watching and re-reads the session.
   *
   * The session is what the card renders from -- and the header, the sidebar and every
   * workforce list besides -- so it is refetched rather than patched from the poll's
   * two-field answer.
   */
  useEffect(() => {
    if (!watching || status.data?.linked !== true) {
      return;
    }

    let cancelled = false;

    void (async () => {
      await reload();

      if (!cancelled) {
        setWatching(false);
        setPendingUrl(null);
        setUnseen(false);
        toast.success('Telegram connected', {
          description: 'Your shift reminders will arrive there.',
        });
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [watching, status.data?.linked, reload, toast]);

  /** Stops the watch eventually, so a link nobody opened does not poll all afternoon. */
  useEffect(() => {
    if (!watching) {
      return;
    }

    const timer = setTimeout(() => {
      setWatching(false);
      setUnseen(true);
    }, WATCH_MS);

    return () => {
      clearTimeout(timer);
    };
  }, [watching]);

  async function handleConnect(): Promise<void> {
    setUnseen(false);

    try {
      const link = await connect.mutateAsync();
      setPendingUrl(link.url);
      setWatching(true);
      /*
       * Opened in a new tab rather than navigating away.
       *
       * On a phone this hands over to the Telegram app and the browser stays where it was,
       * so coming back finds this page still here and already watching. Navigating would
       * lose the page behind an app switch, and with it the thing doing the noticing.
       */
      window.open(link.url, '_blank', 'noopener,noreferrer');
    } catch (cause) {
      const message =
        cause instanceof ApiError ? cause.message : 'Could not start connecting Telegram.';
      toast.error('Not connected', { description: message });
    }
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
            className="w-full sm:w-auto"
            onClick={() => void handleDisconnect()}
            disabled={disconnect.isPending}
          >
            {disconnect.isPending ? 'Disconnecting…' : 'Disconnect'}
          </Button>
        ) : (
          <Button
            className="w-full sm:w-auto"
            onClick={() => void handleConnect()}
            disabled={connect.isPending || watching || unavailable}
          >
            {watching
              ? 'Waiting for Telegram…'
              : connect.isPending
                ? 'Opening Telegram…'
                : unseen
                  ? 'Try again'
                  : 'Connect Telegram'}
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

      {watching && !user.telegramLinked ? (
        <p
          role="status"
          className="flex flex-wrap items-center gap-2 rounded-lg bg-brand-50 px-4 py-3 text-sm text-brand-650"
        >
          {/* Spins while the watch is live, so waiting reads as progress rather than as a
              screen that stopped. `aria-hidden` because the sentence beside it already says
              what is happening, and the whole paragraph is a live region. */}
          <span
            aria-hidden="true"
            className="size-3.5 shrink-0 animate-spin rounded-full border-2 border-brand-500 border-t-transparent"
          />
          {/* `min-w-0` so the sentence shrinks and wraps rather than forcing the row wider
              than the card, which is what a flex item does by default. */}
          <span className="min-w-0 flex-1">
            Press <strong>Start</strong> in Telegram. This page connects on its own the moment you
            do — you can come straight back.
          </span>
          {pendingUrl ? (
            <a
              href={pendingUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="font-semibold underline"
            >
              Open Telegram again
            </a>
          ) : null}
        </p>
      ) : null}

      {unseen && !user.telegramLinked ? (
        /*
         * The watch expired without seeing anything.
         *
         * Auto-detection that quietly fails would be worse than the button it replaced, so
         * this says so and offers both ways on: check once more -- the link is good for
         * fifteen minutes, so pressing Start late still works -- or start over with a new one.
         */
        <div className="flex flex-col gap-2 rounded-lg bg-surface-subtle px-4 py-3 text-sm text-ink-600">
          <p>
            Nothing has arrived from Telegram yet. If you pressed Start, give it a moment and check
            again; if the bot replied with a problem, it will be in that chat.
          </p>
          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              className="font-semibold text-brand-650 underline"
              onClick={() => {
                setUnseen(false);
                setWatching(true);
              }}
            >
              Check again
            </button>
            {pendingUrl ? (
              <a
                href={pendingUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="font-semibold text-brand-650 underline"
              >
                Reopen the link
              </a>
            ) : null}
          </div>
        </div>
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
          {settings?.clockAlertsEnabled ? (
            <li>A confirmation each time you clock in or out.</li>
          ) : null}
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
