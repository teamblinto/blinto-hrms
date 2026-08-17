import { cn } from '@/lib/cn';

export interface IconProps {
  /** Imported SVG asset exported from the Figma file. */
  src: string;
  /** Empty by default: icons here sit beside their own text label. */
  alt?: string;
  size?: number;
  className?: string;
}

/**
 * Renders an exported Figma SVG at an explicit box size. Both dimensions are
 * always set so the intrinsic SVG size can never blow the layout up.
 */
export function Icon({ alt = '', className, size = 16, src }: IconProps): React.JSX.Element {
  return (
    <img
      src={src}
      alt={alt}
      aria-hidden={alt === '' ? true : undefined}
      width={size}
      height={size}
      style={{ height: size, width: size }}
      className={cn('shrink-0 object-contain', className)}
    />
  );
}
