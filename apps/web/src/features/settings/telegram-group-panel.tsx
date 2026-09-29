import type { ReminderSettings } from '@repo/types';
import { type FormEvent, useState } from 'react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { useToast } from '@/components/ui/toast-context';
import {
  useConnectTelegramAnnouncementGroup,
  useDisconnectTelegramAnnouncementGroup,
  useDisconnectTelegramGroup,
  useDisconnectTelegramLeaveGroup,
  useTelegramAnnouncementGroupLink,
  useTelegramGroupLink,
  useTelegramLeaveGroupLink,
  useTestTelegramAnnouncementGroup,
} from '@/data/queries';
import { ApiError } from '@/lib/api-client';

/** Which feed a panel is for. The clock-in feed never shares a chat with the other two. */
export type GroupFeed = 'attendance' | 'leave' | 'announcements';

export interface TelegramGroupPanelProps {
  settings: ReminderSettings;
  /** Administrators only: a group is where the whole organisation reads something. */
  canEdit: boolean;
  /** Defaults to the clock-in feed, which is the one that existed first. */
  feed?: GroupFeed;
}

/**
 * A Telegram group the bot posts to: either the clock-in feed or the daily leave summary.
 *
 * One component for both, because the exchange is identical and the two are meant to stay in
 * step -- two hand-written copies of a two-step Telegram handshake would drift, and the
 * difference between them is four sentences of copy rather than any behaviour.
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
  feed = 'attendance',
  settings,
}: TelegramGroupPanelProps): React.JSX.Element {
  /*
   * All four hooks are called, and the pair used is chosen afterwards.
   *
   * Not a table of hooks keyed by feed, which React does not allow: a hook may not be called
   * conditionally, so the choice has to happen after the calls rather than instead of them.
   */
  const attendanceLink = useTelegramGroupLink();
  const leaveLink = useTelegramLeaveGroupLink();
  const announcementLink = useTelegramAnnouncementGroupLink();
  const attendanceDisconnect = useDisconnectTelegramGroup();
  const leaveDisconnect = useDisconnectTelegramLeaveGroup();
  const announcementDisconnect = useDisconnectTelegramAnnouncementGroup();

  const isLeave = feed === 'leave';
  const isAnnouncements = feed === 'announcements';
  const link = isAnnouncements ? announcementLink : isLeave ? leaveLink : attendanceLink;
  const disconnect = isAnnouncements
    ? announcementDisconnect
    : isLeave
      ? leaveDisconnect
      : attendanceDisconnect;
  const connectedTo = isAnnouncements
    ? settings.telegramAnnouncementGroupTitle
    : isLeave
      ? settings.telegramLeaveGroupTitle
      : settings.telegramGroupTitle;

  const copy = isAnnouncements
    ? {
        heading: 'Announcements & events',
        connect: 'Connect the announcement group',
        change: 'Change the announcement group',
        disconnect: 'Disconnect the announcement group',
        connected: (title: string) =>
          `Organisation-wide announcements, company events and each day's work anniversaries are posted to ${title}.`,
        empty:
          'Post organisation-wide announcements when they go out, new company events, and each day’s work anniversaries to one Telegram group or channel. Optional — departmental announcements are never posted there.',
        removed: 'Announcements and events will not be posted there.',
      }
    : isLeave
      ? {
          heading: 'Leave summary',
          connect: 'Connect the leave group',
          change: 'Change the leave group',
          disconnect: 'Disconnect the leave group',
          connected: (title: string) =>
            `Each morning at the shift start, whoever is on leave that day is posted to ${title} as one message.`,
          empty:
            'Post a single message each morning listing whoever is on leave that day. Optional, and a different group from the clock-in feed — nothing is sent on a day nobody is away.',
          removed: 'The daily leave summary will not be posted.',
        }
      : {
          heading: 'Group feed',
          connect: 'Connect the clock-in group',
          change: 'Change the clock-in group',
          disconnect: 'Disconnect the clock-in group',
          connected: (title: string) =>
            `Clock-ins and clock-outs are posted to ${title}, naming the person and the time.`,
          empty:
            'Post every clock-in and clock-out to one Telegram group, naming the person and the time. Optional — leave it disconnected and only the person themselves is messaged.',
          removed: 'Clock-ins will not be posted there.',
        };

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
      toast.success('Group disconnected', { description: copy.removed });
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
            {copy.heading}
            {connectedTo ? (
              <Badge tone="success">Connected</Badge>
            ) : (
              <Badge tone="neutral">Not connected</Badge>
            )}
          </p>
          <p className="mt-1 max-w-prose text-sm text-ink-500">
            {connectedTo ? copy.connected(connectedTo) : copy.empty}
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
              {/*
                Named for which feed, not just "Connect a group".
                
                Two panels sit here, and two buttons reading the same thing are told apart
                only by the heading above them -- which is exactly the context a screen
                reader announcing a button does not carry.
              */}
              {connectedTo ? copy.change : copy.connect}
            </Button>
            {connectedTo ? (
              <Button
                variant="secondary"
                className="w-full rounded-lg sm:w-auto"
                disabled={disconnect.isPending}
                onClick={() => void remove()}
              >
                {copy.disconnect}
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

      {connectedTo && !isLeave ? (
        <p className="text-xs leading-relaxed text-ink-400">
          The group is told who arrived and when — never how late anybody was. Lateness stays with
          HR and on the employee&rsquo;s own card, which is where it means something rather than
          being a running commentary in front of colleagues. Sending <strong>/stop</strong> in the
          group does the same as disconnecting here.
        </p>
      ) : null}

      {isAnnouncements && canEdit ? (
        <AnnouncementGroupTools connected={Boolean(connectedTo)} settings={settings} />
      ) : null}

      {connectedTo && isLeave ? (
        <p className="text-xs leading-relaxed text-ink-400">
          Only the people actually away that day are listed, read from approved leave each morning —
          so a weekend, a public holiday, or a day nobody is off produces no message at all.
          Clock-ins are never posted here, and this summary is never posted to the clock-in group.
        </p>
      ) : null}
    </div>
  );
}

interface AnnouncementGroupToolsProps {
  connected: boolean;
  settings: ReminderSettings;
}

/**
 * The announcement feed's two extras: connecting by chat id, and a test message.
 *
 * The id is for a channel -- a bot cannot be sent `/start` in one -- or for an administrator
 * who already has it. The server asks Telegram about the chat before saving it, so a typo or a
 * group the bot is not in is refused here rather than discovered when nothing arrives. The
 * test message answers the other question an administrator has after connecting: is it
 * actually working?
 */
function AnnouncementGroupTools({
  connected,
  settings,
}: AnnouncementGroupToolsProps): React.JSX.Element {
  const toast = useToast();
  const connectById = useConnectTelegramAnnouncementGroup();
  const sendTest = useTestTelegramAnnouncementGroup();
  const [chatId, setChatId] = useState('');

  async function connect(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();

    try {
      const updated = await connectById.mutateAsync(chatId.trim());
      setChatId('');
      toast.success('Group connected', {
        description: `Announcements will be posted to ${updated.telegramAnnouncementGroupTitle ?? 'that chat'}.`,
      });
    } catch (cause) {
      const message = cause instanceof ApiError ? cause.message : 'Could not connect that chat.';
      toast.error('Not connected', { description: message });
    }
  }

  async function test(): Promise<void> {
    try {
      await sendTest.mutateAsync();
      toast.success('Test message sent', { description: 'Check the group in Telegram.' });
    } catch (cause) {
      const message = cause instanceof ApiError ? cause.message : 'Could not send the message.';
      toast.error('Not sent', { description: message });
    }
  }

  return (
    <div className="flex flex-col gap-3 border-t border-line-300 pt-4">
      <form
        onSubmit={(event) => void connect(event)}
        className="flex flex-col gap-2 sm:flex-row sm:items-end"
      >
        <Field label="Or connect by chat id" className="min-w-0 flex-1">
          {(props) => (
            <Input
              {...props}
              placeholder="-1001234567890 or @channel_name"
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
          Save chat id
        </Button>
      </form>
      <p className="text-xs leading-relaxed text-ink-400">
        Add the bot to the group (or as an administrator of the channel) first. Nothing about the
        chat is shown here but its name.
      </p>

      {connected ? (
        <div>
          <Button
            variant="secondary"
            className="w-full rounded-lg sm:w-auto"
            disabled={sendTest.isPending}
            onClick={() => void test()}
          >
            Send test message
          </Button>
        </div>
      ) : null}
    </div>
  );
}
