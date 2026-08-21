import { type InputHTMLAttributes, useId, useState } from 'react';

import { cn } from '@/lib/cn';

import { CONTROL_BASE } from './input';

export type PasswordInputProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> & {
  /**
   * Classes for the input itself, *replacing* the shared control styling rather than adding
   * to it. The login screen sizes its own fields and would otherwise end up with two sets of
   * padding utilities fighting, since `cn` does not resolve Tailwind conflicts.
   */
  className?: string;
  /** Classes for the positioning wrapper, which is what the caller's grid sees. */
  containerClassName?: string;
};

/**
 * An eye, drawn in two states.
 *
 * Inline rather than the exported `eye.svg` asset because there is only one of those, and an
 * eye that never changes says nothing about which state the field is in -- the icon has to be
 * the answer, not just the switch. Crossed out means hidden, open means visible.
 */
function EyeIcon({ open }: { open: boolean }): React.JSX.Element {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      width={17}
      height={17}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.9}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z" />
      <circle cx="12" cy="12" r="3.1" />
      {open ? null : <path d="M4 20 20 4" />}
    </svg>
  );
}

/**
 * A password field with a show/hide toggle.
 *
 * Worth having everywhere rather than on the profile form alone: a password typed blind is
 * the most common reason a correct password is reported as wrong, and the two places it
 * mattered most -- signing in, and the forced change an administrator lands on -- had no way
 * to check what had been typed.
 *
 * The toggle is a real button, so it is reachable by keyboard and announces which state it
 * will move to. It is deliberately *not* inside the label: clicking it must never focus or
 * submit anything, only reveal.
 */
export function PasswordInput({
  className = CONTROL_BASE,
  containerClassName,
  id,
  ...rest
}: PasswordInputProps): React.JSX.Element {
  const [visible, setVisible] = useState(false);
  const fallbackId = useId();
  const inputId = id ?? fallbackId;

  return (
    <div className={cn('relative', containerClassName)}>
      <input
        {...rest}
        id={inputId}
        type={visible ? 'text' : 'password'}
        // Room for the button, so a long password never runs underneath it.
        className={cn('pr-11', className)}
      />
      <button
        type="button"
        // Says what the next click does, not what the current state is -- which is what a
        // screen reader user needs from a control.
        aria-label={visible ? 'Hide password' : 'Show password'}
        aria-pressed={visible}
        aria-controls={inputId}
        onClick={() => setVisible((current) => !current)}
        className={cn(
          'absolute top-1/2 right-2 -translate-y-1/2 rounded-lg p-1.5',
          'text-ink-400 transition-colors duration-150',
          'hover:bg-surface-subtle hover:text-ink-700',
          'focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:outline-none',
        )}
      >
        <EyeIcon open={visible} />
      </button>
    </div>
  );
}
