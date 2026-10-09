import type { TeamGroupStatus } from '@repo/types';

import { Button } from '@/components/ui/button';
import { useToast } from '@/components/ui/toast-context';
import { useSendMyTeamGroupLink } from '@/data/queries';
import { ApiError } from '@/lib/api-client';
import { formatInstantDateTime } from '@/lib/format';

export interface TeamGroupJoinProps {
  status: TeamGroupStatus;
  /** A single line for the checklist, rather than the explanation the profile gives. */
  compact?: boolean;
}

/**
 * Joining the team's Telegram group, from the signed-in person's side.
 *
 * The link opens Telegram, which shows "Request to join"; the bot approves it within
 * seconds, and this screen notices on its own (the status is re-read while a link is live).
 * A link that has run out, or a person who left, gets a fresh one from the button -- the bot
 * sends it in their private chat too.
 */
export function TeamGroupJoin({
  compact = false,
  status,
}: TeamGroupJoinProps): React.JSX.Element | null {
  const send = useSendMyTeamGroupLink();
  const toast = useToast();
  const group = status.groupTitle ?? 'the team group';

  async function requestLink(): Promise<void> {
    try {
      const next = await send.mutateAsync();

      if (next.state === 'JOINED') {
        toast.success('You are already in', { description: `You are a member of ${group}.` });
        return;
      }

      toast.success('Link sent', {
        description: 'The bot sent it to you on Telegram as well. Tap it and send the request.',
      });
    } catch (cause) {
      const message = cause instanceof ApiError ? cause.message : 'Could not create a link.';
      toast.error('No link yet', { description: message });
    }
  }

  switch (status.state) {
    case 'NOT_CONFIGURED':
      return null;

    case 'JOINED':
      return compact ? null : (
        <p className="text-sm font-medium text-ink-700">You are in {group}.</p>
      );

    case 'NOT_CONNECTED':
      return compact ? null : (
        <p className="text-sm text-ink-500">
          Connect Telegram above first. The bot sends you a link to {group} as soon as you do.
        </p>
      );

    case 'LINK_SENT':
      return (
        <div className={compact ? 'flex items-center gap-2' : 'flex flex-col gap-2'}>
          {status.inviteLink ? (
            <a
              href={status.inviteLink}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center rounded-lg bg-brand-500 px-4 py-2 text-sm font-semibold text-white shadow-brand hover:bg-brand-600"
            >
              {compact ? 'Join' : `Join ${group}`}
            </a>
          ) : null}
          {compact ? null : (
            <p className="text-xs text-ink-400">
              Telegram asks you to send a join request; it is approved straight away.
              {status.inviteExpiresAt
                ? ` The link works until ${formatInstantDateTime(status.inviteExpiresAt)}.`
                : ''}{' '}
              <button
                type="button"
                className="font-semibold text-brand-650 underline"
                disabled={send.isPending}
                onClick={() => void requestLink()}
              >
                Send a new link
              </button>
            </p>
          )}
        </div>
      );

    default:
      // NOT_INVITED or LEFT: nothing live, so offer one.
      return (
        <Button
          size="sm"
          variant={compact ? 'secondary' : 'primary'}
          className="rounded-lg"
          disabled={send.isPending}
          onClick={() => void requestLink()}
        >
          {send.isPending
            ? 'Creating link…'
            : status.state === 'LEFT'
              ? 'Rejoin'
              : compact
                ? 'Get link'
                : `Get my link to ${group}`}
        </Button>
      );
  }
}
