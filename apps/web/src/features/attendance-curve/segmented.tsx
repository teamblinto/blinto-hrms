import { useId } from 'react';

import { cn } from '@/lib/cn';

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
  disabled?: boolean;
  /** Why it is disabled, shown on hover and read out with the option. */
  hint?: string;
}

export interface SegmentedProps<T extends string> {
  /** The group's accessible name. */
  label: string;
  value: T;
  options: readonly SegmentedOption<T>[];
  onChange: (value: T) => void;
  className?: string;
}

/**
 * A row of radio buttons drawn as one pill: the chart switch, counts or percentages.
 *
 * Real radio inputs underneath, so arrow keys move between the options, a screen reader
 * announces "radio, 2 of 3", and the group is one tab stop -- what a row of toggle buttons
 * would each have to fake.
 */
export function Segmented<T extends string>({
  className,
  label,
  onChange,
  options,
  value,
}: SegmentedProps<T>): React.JSX.Element {
  const name = useId();

  return (
    <div
      role="radiogroup"
      aria-label={label}
      className={cn('inline-flex rounded-lg bg-surface-subtle p-1 ring-1 ring-line-300', className)}
    >
      {options.map((option) => {
        const checked = option.value === value;

        return (
          <label
            key={option.value}
            title={option.hint}
            className={cn(
              'relative flex min-h-9 min-w-0 flex-1 cursor-pointer items-center justify-center rounded-md px-3 text-sm font-medium whitespace-nowrap transition-colors',
              'has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-brand-500',
              checked ? 'bg-white text-ink-900 shadow-sm' : 'text-ink-500 hover:text-ink-800',
              option.disabled && 'cursor-not-allowed text-ink-300 hover:text-ink-300',
            )}
          >
            <input
              type="radio"
              name={name}
              value={option.value}
              checked={checked}
              disabled={option.disabled}
              aria-description={option.disabled ? option.hint : undefined}
              onChange={() => onChange(option.value)}
              className="sr-only"
            />
            {option.label}
          </label>
        );
      })}
    </div>
  );
}
