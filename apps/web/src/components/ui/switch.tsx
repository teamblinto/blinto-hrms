import { cn } from '@/lib/cn';

export interface SwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  /** The accessible name, since the visible label usually sits in a row beside it. */
  label: string;
  disabled?: boolean;
  /** Id of the element describing the switch, for screen readers. */
  describedBy?: string;
  className?: string;
}

/**
 * A toggle.
 *
 * A `button` with `role="switch"` rather than a styled checkbox, because a checkbox answers
 * "is this selected" and a switch answers "is this on" -- and a screen reader says so. Space
 * and Enter both flip it, as a button gives for free.
 *
 * Disabled is drawn as locked rather than faded: the permission editor shows an
 * administrator's switches on and unmovable, and a washed-out "on" reads as "off, and
 * broken".
 */
export function Switch({
  checked,
  className,
  describedBy,
  disabled = false,
  label,
  onChange,
}: SwitchProps): React.JSX.Element {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      aria-describedby={describedBy}
      disabled={disabled}
      onClick={() => {
        onChange(!checked);
      }}
      className={cn(
        'relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors duration-200 ease-out',
        'focus-visible:ring-2 focus-visible:ring-brand-500/40 focus-visible:ring-offset-2 focus-visible:outline-none',
        checked ? 'bg-brand-500' : 'bg-line-400',
        disabled ? 'cursor-not-allowed opacity-70' : 'cursor-pointer',
        className,
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          'inline-block size-5 rounded-full bg-white shadow-card transition-transform duration-200 ease-out',
          checked ? 'translate-x-5.5' : 'translate-x-0.5',
        )}
      />
    </button>
  );
}
