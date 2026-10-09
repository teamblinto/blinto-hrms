import type {
  AuthenticatedUser,
  GiftStatus,
  Onboarding,
  OnboardingItem,
  SaveOnboardingInput,
} from '@repo/types';
import { useId, useState } from 'react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { useToast } from '@/components/ui/toast-context';
import {
  useCompleteOnboarding,
  useInviteToTeamGroup,
  useOnboardingFor,
  useReopenOnboarding,
  useSaveOnboarding,
  useTeamGroupFor,
} from '@/data/queries';
import { ApiError } from '@/lib/api-client';
import { cn } from '@/lib/cn';
import { formatInstantDateTime, formatMediumDate } from '@/lib/format';

import { OnboardingChecklist, OnboardingProgress } from './onboarding-checklist';
import { GIFT_OPTIONS } from './gift-options';
import { OnboardingSetupDialog } from './onboarding-setup-dialog';

/** The checklist as a save, so one line can change without re-entering the rest. */
function asSave(
  onboarding: Onboarding,
  changes: Partial<SaveOnboardingInput>,
): SaveOnboardingInput {
  return {
    documentsNotRequired: onboarding.documentsNotRequired,
    documents: onboarding.documents.map((document) => ({
      id: document.id,
      name: document.name,
      submitted: document.submitted,
    })),
    giftStatus: onboarding.giftStatus,
    ...changes,
  };
}

export interface OnboardingCardProps {
  person: AuthenticatedUser;
  /** HR and administrators: may set the checklist up and tick its lines. */
  canEdit: boolean;
  /** Opens the setup wizard as the page loads, which is how approving somebody leads here. */
  startOpen?: boolean;
  onStartOpenHandled?: () => void;
}

/**
 * A new joiner's checklist on their record, where HR works through it.
 *
 * Documents are ticked here as they arrive and the gift is one of three answers, each saved
 * the moment it is chosen; the wizard is for setting the list up or changing what is on it.
 * The Telegram lines are the employee's to complete, and this card can only nudge them: by
 * sending the link into the team group again.
 */
export function OnboardingCard({
  canEdit,
  onStartOpenHandled,
  person,
  startOpen = false,
}: OnboardingCardProps): React.JSX.Element | null {
  const onboarding = useOnboardingFor(person.id);
  const teamGroup = useTeamGroupFor(person.id);
  const save = useSaveOnboarding();
  const complete = useCompleteOnboarding();
  const reopen = useReopenOnboarding();
  const invite = useInviteToTeamGroup();
  const toast = useToast();
  const giftName = useId();
  const [editing, setEditing] = useState(false);
  /** Set once the wizard that opened by itself has been closed, so it stays closed. */
  const [autoDismissed, setAutoDismissed] = useState(false);

  const current = onboarding.data?.onboarding ?? null;
  const busy = save.isPending || complete.isPending || reopen.isPending;

  /*
   * Approving or adding somebody brings HR here with the wizard asked for. It opens once the
   * record has loaded, so it opens as "set up" or "edit" correctly, and closing it is what
   * drops the request -- so a reload while it is open shows it again, and after does not.
   */
  const autoOpen =
    startOpen && !autoDismissed && onboarding.isSuccess && canEdit && !person.deletedAt;
  const dialogOpen = editing || autoOpen;

  function closeDialog(): void {
    setEditing(false);

    if (autoOpen) {
      setAutoDismissed(true);
      onStartOpenHandled?.();
    }
  }

  if (onboarding.isPending || onboarding.isError) {
    return null;
  }

  async function apply(changes: Partial<SaveOnboardingInput>, success: string): Promise<void> {
    if (!current) {
      return;
    }

    try {
      await save.mutateAsync({ userId: person.id, body: asSave(current, changes) });
      toast.success(success);
    } catch (cause) {
      const message = cause instanceof ApiError ? cause.message : 'Could not save the change.';
      toast.error('Not saved', { description: message });
    }
  }

  async function toggleDocument(documentId: string, submitted: boolean): Promise<void> {
    if (!current) {
      return;
    }

    await apply(
      {
        documents: current.documents.map((document) => ({
          id: document.id,
          name: document.name,
          submitted: document.id === documentId ? submitted : document.submitted,
        })),
      },
      submitted ? 'Marked as received' : 'Marked as outstanding',
    );
  }

  async function setGift(giftStatus: GiftStatus): Promise<void> {
    await apply({ giftStatus }, 'Gift updated');
  }

  async function sendInvite(): Promise<void> {
    try {
      const status = await invite.mutateAsync(person.id);
      toast.success(status.state === 'JOINED' ? 'Already in the group' : 'Invite sent', {
        description:
          status.state === 'JOINED'
            ? `${person.firstName} is already a member.`
            : `The bot sent ${person.firstName} a personal link on Telegram.`,
      });
    } catch (cause) {
      const message = cause instanceof ApiError ? cause.message : 'Could not send the invite.';
      toast.error('Invite not sent', { description: message });
    }
  }

  async function run(action: 'complete' | 'reopen'): Promise<void> {
    try {
      if (action === 'complete') {
        await complete.mutateAsync(person.id);
        toast.success('Onboarding completed');
      } else {
        await reopen.mutateAsync(person.id);
        toast.success('Onboarding reopened');
      }
    } catch (cause) {
      const message =
        cause instanceof ApiError ? cause.message : 'Could not change the onboarding.';
      toast.error('Not changed', { description: message });
    }
  }

  function action(item: OnboardingItem): React.ReactNode {
    if (!canEdit || !current) {
      return null;
    }

    if (item.kind === 'DOCUMENT') {
      const documentId = item.key.replace(/^document:/, '');
      const done = item.state === 'DONE';

      return (
        <Button
          size="sm"
          variant={done ? 'subtle' : 'secondary'}
          className="rounded-lg"
          disabled={busy}
          aria-label={`${done ? 'Undo' : 'Mark received'}: ${item.label}`}
          onClick={() => void toggleDocument(documentId, !done)}
        >
          {done ? 'Undo' : 'Received'}
        </Button>
      );
    }

    if (item.kind === 'TELEGRAM_GROUP' && item.state === 'PENDING' && teamGroup.data) {
      const state = teamGroup.data.state;

      if (state === 'NOT_CONNECTED') {
        return <span className="text-xs text-ink-400">Waiting for Telegram</span>;
      }

      return (
        <Button
          size="sm"
          variant="secondary"
          className="rounded-lg"
          disabled={invite.isPending}
          onClick={() => void sendInvite()}
        >
          {state === 'LINK_SENT' ? 'Resend invite' : 'Send invite'}
        </Button>
      );
    }

    if (item.kind === 'TELEGRAM_CONNECTED' && item.state === 'PENDING') {
      return <span className="text-xs text-ink-400">Done by them</span>;
    }

    return null;
  }

  return (
    <>
      {dialogOpen ? (
        <OnboardingSetupDialog person={person} existing={current} onClose={closeDialog} />
      ) : null}

      <Card className="flex flex-col gap-5 p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="flex flex-wrap items-center gap-2 font-display text-xl leading-tight font-semibold tracking-tight text-ink-900">
              Onboarding
              {current ? (
                current.status === 'COMPLETED' ? (
                  <Badge tone="success">Completed</Badge>
                ) : (
                  <Badge tone="warning">In progress</Badge>
                )
              ) : (
                <Badge tone="neutral">Not set up</Badge>
              )}
            </h2>
            <p className="mt-1 text-sm text-ink-500">
              {current
                ? describe(current)
                : 'No checklist for this person. Set one up for a new joiner: documents, the welcome gift, and joining Telegram.'}
            </p>
          </div>

          {canEdit && !person.deletedAt ? (
            <div className="flex w-full shrink-0 flex-col gap-2 sm:w-auto sm:flex-row sm:flex-wrap">
              <Button
                variant={current ? 'secondary' : 'primary'}
                className="w-full rounded-lg sm:w-auto"
                onClick={() => setEditing(true)}
              >
                {current ? 'Edit checklist' : 'Set up onboarding'}
              </Button>
              {current?.status === 'IN_PROGRESS' ? (
                <Button
                  variant="secondary"
                  className="w-full rounded-lg sm:w-auto"
                  disabled={busy}
                  onClick={() => void run('complete')}
                >
                  Mark complete
                </Button>
              ) : null}
              {current?.status === 'COMPLETED' ? (
                <Button
                  variant="secondary"
                  className="w-full rounded-lg sm:w-auto"
                  disabled={busy}
                  onClick={() => void run('reopen')}
                >
                  Reopen
                </Button>
              ) : null}
            </div>
          ) : null}
        </div>

        {current ? (
          <>
            <OnboardingProgress onboarding={current} />
            <OnboardingChecklist items={current.items} renderAction={action} />

            {canEdit ? (
              <fieldset className="flex flex-col gap-2 rounded-xl border border-line-300 bg-surface-subtle px-4 py-3">
                <legend className="px-1 text-sm font-semibold text-ink-700">Welcome gift</legend>
                <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Welcome gift">
                  {GIFT_OPTIONS.map((option) => (
                    <label
                      key={option.value}
                      className={cn(
                        'inline-flex cursor-pointer items-center gap-2 rounded-lg px-3 py-1.5 text-sm font-medium ring-1',
                        current.giftStatus === option.value
                          ? 'bg-brand-50 text-brand-700 ring-brand-200'
                          : 'bg-white text-ink-700 ring-line-300 hover:ring-brand-200',
                      )}
                    >
                      <input
                        type="radio"
                        name={giftName}
                        className="size-4 accent-brand-500"
                        checked={current.giftStatus === option.value}
                        disabled={busy}
                        onChange={() => void setGift(option.value)}
                      />
                      {option.label}
                    </label>
                  ))}
                </div>
              </fieldset>
            ) : null}

            {teamGroup.data?.state === 'LINK_SENT' && teamGroup.data.inviteExpiresAt ? (
              <p className="text-xs text-ink-400">
                Their team group link works until{' '}
                {formatInstantDateTime(teamGroup.data.inviteExpiresAt)}.
              </p>
            ) : null}
          </>
        ) : null}
      </Card>
    </>
  );
}

function describe(onboarding: Onboarding): string {
  const started = `Started ${formatMediumDate(onboarding.startedAt)}${
    onboarding.startedByName ? ` by ${onboarding.startedByName}` : ''
  }.`;

  if (onboarding.status === 'COMPLETED' && onboarding.completedAt) {
    return `${started} Completed ${formatMediumDate(onboarding.completedAt)}${
      onboarding.completedByName
        ? ` by ${onboarding.completedByName}`
        : ', when the last item was done'
    }.`;
  }

  return started;
}
