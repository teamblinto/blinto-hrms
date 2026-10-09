import type { Onboarding } from '@repo/types';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';

import { queryKeys } from '@/data/queries';

/**
 * Re-reads the checklist when the live Telegram state has moved past it.
 *
 * The two Telegram lines tick themselves elsewhere -- connecting is noticed by the session,
 * joining by the team group status, which is re-asked while a link is live -- but the
 * checklist is its own cached query and would otherwise go on showing them as to do until it
 * next went stale. When either is visibly ahead of the checklist, the checklist is re-read.
 */
export function useOnboardingFreshness(
  onboarding: Onboarding | null,
  live: { telegramLinked: boolean; joinedTeamGroup: boolean },
): void {
  const queryClient = useQueryClient();
  const pending = (kind: string): boolean =>
    onboarding?.items.some((item) => item.kind === kind && item.state === 'PENDING') ?? false;
  const behind =
    (live.telegramLinked && pending('TELEGRAM_CONNECTED')) ||
    (live.joinedTeamGroup && pending('TELEGRAM_GROUP'));

  useEffect(() => {
    if (behind) {
      void queryClient.invalidateQueries({ queryKey: queryKeys.onboarding });
    }
  }, [behind, queryClient]);
}
