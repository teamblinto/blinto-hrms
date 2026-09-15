import type { Notification } from '@repo/types';

import { Avatar } from '@/components/ui/avatar';
import { cn } from '@/lib/cn';

import { GLYPHS, TONES, VISUALS } from './notification-visuals';

function Glyph({ name, size }: { name: keyof typeof GLYPHS; size: number }): React.JSX.Element {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      // Heavier than the 1.75 the panel used before. These are drawn small and often sit on
      // a saturated fill, where a hairline stroke greys out into the disc behind it.
      strokeWidth={2.2}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {GLYPHS[name]}
    </svg>
  );
}

/**
 * Who a notification is about, and what happened to them.
 *
 * The photograph is the point: a column of identical tinted discs made every row look the
 * same, and scanning for "did Rafsan clock in" meant reading fourteen titles. A face is
 * recognised before any of them. The type still has to be visible, so it rides as a small
 * badge on the corner rather than being replaced.
 *
 * Plenty of notifications have no actor -- a holiday was declared, an announcement went out
 * on a schedule -- and those keep the tinted disc they always had. An avatar standing in for
 * nobody would be worse than none.
 */
export function NotificationAvatar({
  notification,
}: {
  notification: Notification;
}): React.JSX.Element {
  const { glyph, tone } = VISUALS[notification.type];
  const actor = notification.actor;

  if (!actor) {
    return (
      <span
        aria-hidden="true"
        className={cn(
          'flex size-10 shrink-0 items-center justify-center rounded-xl',
          TONES[tone].disc,
        )}
      >
        <Glyph name={glyph} size={19} />
      </span>
    );
  }

  return (
    <span aria-hidden="true" className="relative shrink-0">
      <Avatar
        name={actor.fullName}
        src={actor.avatarUrl ?? undefined}
        size={40}
        className="rounded-xl ring-1 ring-line-200"
      />
      {/*
        The white ring is structural, not decoration: the badge sits on an arbitrary
        photograph, and without a ring a green tick lands on a green shirt and vanishes.
      */}
      <span
        className={cn(
          'absolute -right-1 -bottom-1 flex size-[18px] items-center justify-center rounded-full ring-2 ring-white',
          TONES[tone].badge,
        )}
      >
        <Glyph name={glyph} size={11} />
      </span>
    </span>
  );
}
