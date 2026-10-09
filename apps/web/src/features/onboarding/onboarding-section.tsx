import { Badge } from '@/components/ui/badge';
import { useMyOnboarding, useMyTeamGroup } from '@/data/queries';
import { useCurrentUser } from '@/features/auth/session-context';
import { formatMediumDate } from '@/lib/format';

import { OnboardingChecklist, OnboardingProgress } from './onboarding-checklist';
import { TeamGroupJoin } from './team-group-join';
import { useOnboardingFreshness } from './use-onboarding-freshness';

/**
 * The profile's record of onboarding: every line, with what is finished struck through.
 *
 * Kept after onboarding completes, unlike the dashboard card -- the profile is where
 * somebody looks things up about themselves, and "what did I hand in when I joined" is one
 * of those things. Absent for anybody who was never onboarded.
 */
export function OnboardingSection(): React.JSX.Element | null {
  const user = useCurrentUser();
  const onboarding = useMyOnboarding();
  const teamGroup = useMyTeamGroup();
  const current = onboarding.data?.onboarding ?? null;

  useOnboardingFreshness(current, {
    telegramLinked: user.telegramLinked,
    joinedTeamGroup: teamGroup.data?.state === 'JOINED',
  });

  if (!current) {
    return null;
  }

  return (
    <section
      aria-labelledby="onboarding-heading"
      className="flex flex-col gap-4 border-t border-line-300 px-6 py-8"
    >
      <div>
        <h2
          id="onboarding-heading"
          className="flex flex-wrap items-center gap-2 text-base font-semibold text-ink-800"
        >
          Onboarding
          {current.status === 'COMPLETED' ? (
            <Badge tone="success">Completed</Badge>
          ) : (
            <Badge tone="warning">In progress</Badge>
          )}
        </h2>
        <p className="mt-1 text-sm text-ink-500">
          {current.status === 'COMPLETED' && current.completedAt
            ? `Completed ${formatMediumDate(current.completedAt)}.`
            : 'What is left to finish settling in. HR ticks the documents and the gift.'}
        </p>
      </div>

      <OnboardingProgress onboarding={current} />
      <OnboardingChecklist items={current.items} />
    </section>
  );
}

/**
 * Joining the team group, under the Telegram connect controls.
 *
 * Shown to everybody once a team group exists, onboarding or not: somebody who joined
 * before it was set up needs the same way in.
 */
export function TeamGroupSection(): React.JSX.Element | null {
  const teamGroup = useMyTeamGroup();
  const status = teamGroup.data;

  if (!status || status.state === 'NOT_CONFIGURED') {
    return null;
  }

  return (
    <section
      aria-labelledby="team-group-heading"
      className="flex flex-col gap-3 border-t border-line-300 px-6 py-8"
    >
      <div>
        <h2
          id="team-group-heading"
          className="flex flex-wrap items-center gap-2 text-base font-semibold text-ink-800"
        >
          Team group
          {status.state === 'JOINED' ? <Badge tone="success">Joined</Badge> : null}
        </h2>
        <p className="mt-1 text-sm text-ink-500">
          {status.groupTitle ?? 'The team group'} is where the team talks on Telegram. Your link is
          personal: the bot lets in your own Telegram account and nobody else.
        </p>
      </div>
      <TeamGroupJoin status={status} />
    </section>
  );
}
