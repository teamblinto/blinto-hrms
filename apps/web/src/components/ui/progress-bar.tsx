import { cn } from '@/lib/cn';

export interface ProgressBarProps {
  value: number;
  max: number;
  /** CSS colour for the filled track. */
  accent: string;
  label: string;
  className?: string;
}

export function ProgressBar({
  accent,
  className,
  label,
  max,
  value,
}: ProgressBarProps): React.JSX.Element {
  const percentage = max > 0 ? Math.min(100, Math.max(0, (value / max) * 100)) : 0;

  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuenow={value}
      aria-valuemin={0}
      aria-valuemax={max}
      className={cn('h-2 w-full overflow-hidden rounded-full bg-line-300', className)}
    >
      <div
        className="h-full rounded-full transition-[width] duration-300"
        style={{ backgroundColor: accent, width: `${percentage}%` }}
      />
    </div>
  );
}
