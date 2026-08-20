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
    // A gradient rather than a flat fill, and a shadow in the brand hue: the hero is the
    // one place on the page where depth should be obvious, and a single deep blue at this
    // size looks like a placeholder.
    <section className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-brand-700 via-brand-700 to-brand-800 shadow-panel">
      <img
        src={bannerWave}
        alt=""
        aria-hidden="true"
        className="pointer-events-none absolute -top-14 left-[223px] hidden h-[485px] w-[1050px] max-w-none -rotate-[0.68deg] opacity-90 sm:block"
      />

      {/*
        Stacked and left-aligned on a phone, a row from `sm` up. Wrapping alone was not
        enough: the action would drop below the name and then sit centred under a
        left-aligned block, which reads as a mistake rather than a layout.
      */}
      <div className="relative flex min-h-[168px] flex-col items-start justify-between gap-5 px-5 py-6 sm:flex-row sm:flex-wrap sm:items-center sm:gap-6 sm:px-8 sm:py-8">
        <div className="flex min-w-0 items-center gap-4 sm:gap-5">
          <Avatar
            name={user.name}
            src={user.avatarUrl}
            size={64}
            className="shrink-0 ring-4 ring-white/25 sm:size-[92px]"
          />
          <div className="min-w-0 text-white">
            <p className="font-display text-lg leading-snug font-bold tracking-tight sm:text-[22px] sm:leading-[1.4]">
              {user.name}
            </p>
            <p className="mt-1 text-sm font-medium text-brand-100 sm:mt-2 sm:text-base">
              {user.title}
            </p>
          </div>
        </div>

        <div className="flex w-full flex-col items-start gap-2 sm:w-auto sm:items-center">
          {action}
          {actionNote ? <p className="text-xs text-brand-200">{actionNote}</p> : null}
        </div>
      </div>
    </section>
  );
}
