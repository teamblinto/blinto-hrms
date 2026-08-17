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
  const dimensions = { height: size, width: size };

  if (src) {
    return (
      <img
        src={src}
        alt={name}
        width={size}
        height={size}
        style={dimensions}
        className={cn('shrink-0 rounded-full border border-brand-50 object-cover', className)}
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
        'inline-flex shrink-0 items-center justify-center rounded-full font-bold',
        INITIAL_PALETTES[paletteIndex],
        className,
      )}
    >
      {initialsOf(name)}
    </span>
  );
}
