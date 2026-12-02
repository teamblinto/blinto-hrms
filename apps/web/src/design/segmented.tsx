import type { ReactNode } from 'react';

import { cn } from '@/lib/cn';

export interface ToggleOption<T extends string> {
  value: T;
  label: ReactNode;
}

export interface ToggleGroupProps<T extends string> {
  options: readonly ToggleOption<T>[];
  value: T;
  onChange: (value: T) => void;
}

/** Buttons with `aria-pressed`, one pressed at a time (shared by `.seg` and `.utabs`). */
export function ToggleButtons<T extends string>({
  options,
  value,
  onChange,
}: ToggleGroupProps<T>): React.JSX.Element {
  return (
    <>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={o.value === value}
          onClick={() => {
            onChange(o.value);
          }}
        >
          {o.label}
        </button>
      ))}
    </>
  );
}

/** `.seg` (attendance.js:97, home.js): a segmented control. */
export function Segmented<T extends string>({
  label,
  className,
  ...rest
}: ToggleGroupProps<T> & {
  /** Accessible name of the group, e.g. "Team attendance view". */
  label: string;
  className?: string;
}): React.JSX.Element {
  return (
    <div className={cn('seg', className)} role="group" aria-label={label}>
      <ToggleButtons {...rest} />
    </div>
  );
}
