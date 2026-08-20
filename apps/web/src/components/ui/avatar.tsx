import { useState } from 'react';

import { cn } from '@/lib/cn';
import { initialsOf } from '@/lib/format';

export interface AvatarProps {
  name: string;
  src?: string;
  size?: number;
  className?: string;
}

/**
 * Photo avatar when the person has one, otherwise the initials chip the design
 * falls back to. A deterministic palette keeps the same person the same colour.
 */
const INITIAL_PALETTES = [
  'bg-brand-150 text-brand-900',
  'bg-warning-100 text-warning-900',
  'bg-success-50 text-success-500',
  'bg-line-200 text-ink-600',
];

export function Avatar({ className, name, size = 40, src }: AvatarProps): React.JSX.Element {
  // Whether this particular URL failed to load. Keyed by `src` so a changed photo gets a
  // fresh attempt rather than inheriting the last one's failure.
  const [failedSrc, setFailedSrc] = useState<string | null>(null);

  // Inline width/height rather than classes, because the size is a number a caller passes.
  // A responsive override is still possible: a `size-*` utility in `className` wins over
  // these, which is how the banner grows its avatar from `sm` up.
  const dimensions = { height: size, width: size };

  if (src && failedSrc !== src) {
    return (
      <img
        src={src}
        alt={name}
        width={size}
        height={size}
        style={dimensions}
        /*
         * Google's avatar host serves `lh3.googleusercontent.com` URLs that it will refuse
         * for some referrers, which is one of the two reasons a Google photo "sometimes"
         * fails to appear. Sending no referrer is what makes it reliable, and costs nothing
         * for any other host.
         */
        referrerPolicy="no-referrer"
        /*
         * The other reason: these URLs expire and rotate. Falling back to the initials chip
         * means a dead link degrades to the same thing as having no photo at all, rather than
         * to the browser's broken-image icon -- which reads as the app being broken.
         */
        onError={() => setFailedSrc(src)}
        // A white ring plus a shadow, so an avatar stacked over a coloured header or
        // overlapping another avatar still reads as a separate disc.
        className={cn(
          'shrink-0 rounded-full object-cover ring-2 ring-white shadow-card',
          className,
        )}
      />
    );
  }

  const paletteIndex =
    [...name].reduce((total, char) => total + char.codePointAt(0)!, 0) % INITIAL_PALETTES.length;

  return (
    <span
      role="img"
      aria-label={name}
      style={{ ...dimensions, fontSize: Math.round(size * 0.4) }}
      className={cn(
        'inline-flex shrink-0 items-center justify-center rounded-full font-bold ring-2 ring-white shadow-card',
        INITIAL_PALETTES[paletteIndex],
        className,
      )}
    >
      {initialsOf(name)}
    </span>
  );
}
