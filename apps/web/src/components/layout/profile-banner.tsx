import type { ReactNode } from 'react';

import bannerWave from '@/assets/icons/banner-wave.svg';
import { Avatar } from '@/components/ui/avatar';
import type { CurrentUser } from '@/data/types';

export interface ProfileBannerProps {
  user: CurrentUser;
  action: ReactNode;
  /** Small caption rendered under the action, e.g. the shift start time. */
  actionNote?: ReactNode;
}

/** The deep-blue hero card that opens the dashboard and leave screens. */
export function ProfileBanner({ action, actionNote, user }: ProfileBannerProps): React.JSX.Element {
  return (
    <section className="relative overflow-hidden rounded-2xl bg-brand-700">
      <img
        src={bannerWave}
        alt=""
        aria-hidden="true"
        className="pointer-events-none absolute -top-14 left-[223px] hidden h-[485px] w-[1050px] max-w-none -rotate-[0.68deg] opacity-90 sm:block"
      />

      <div className="relative flex min-h-[168px] flex-wrap items-center justify-between gap-6 px-6 py-8 sm:px-8">
        <div className="flex min-w-0 items-center gap-5">
          <Avatar name={user.name} src={user.avatarUrl} size={92} />
          <div className="min-w-0 text-white">
            <p className="font-display text-[22px] leading-[1.4] font-bold">{user.name}</p>
            <p className="mt-2 text-base font-medium">{user.title}</p>
          </div>
        </div>

        <div className="flex flex-col items-center gap-2">
          {action}
          {actionNote ? <p className="text-xs text-brand-200">{actionNote}</p> : null}
        </div>
      </div>
    </section>
  );
}
