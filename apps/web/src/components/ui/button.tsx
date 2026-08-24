import type { ButtonHTMLAttributes, ReactNode } from 'react';

import { cn } from '@/lib/cn';

export type ButtonVariant =
  'primary' | 'secondary' | 'ghost' | 'onBrand' | 'success' | 'danger' | 'subtle';

export type ButtonSize = 'sm' | 'md' | 'lg';

/*
 * One idea repeated across every variant: hovering deepens the surface and lifts it a
 * hair, pressing puts it back down. The press is what makes a button feel like a physical
 * control rather than a rectangle that changes colour -- and it is only 1px, because a
 * larger travel starts to look like a bug.
 *
 * Solid variants carry a shadow tinted with their own hue; outlined ones darken their
 * border instead, since a white surface has nothing to deepen.
 */
const VARIANTS: Record<ButtonVariant, string> = {
  danger:
    'border border-line-400 bg-white text-ink-800 shadow-card hover:border-danger-500 hover:bg-danger-50 hover:text-danger-700 hover:shadow-card-hover active:bg-danger-50 active:shadow-card',
  ghost: 'text-brand-500 hover:bg-brand-50 hover:text-brand-600 active:bg-brand-100',
  onBrand:
    'bg-white text-brand-500 shadow-card hover:bg-brand-50 hover:shadow-card-hover active:bg-brand-100',
  primary:
    'bg-brand-500 text-white shadow-brand hover:bg-brand-600 hover:shadow-panel active:bg-brand-700 active:shadow-brand',
  secondary:
    'border border-line-400 bg-white text-ink-800 shadow-card hover:border-brand-200 hover:bg-brand-50/40 hover:text-brand-700 hover:shadow-card-hover active:bg-brand-50 active:shadow-card',
  subtle: 'bg-surface-subtle text-ink-700 hover:bg-line-200 hover:text-ink-900 active:bg-line-300',
  success:
    'bg-success-500 text-white shadow-card hover:bg-success-600 hover:shadow-card-hover active:bg-success-600',
};

const SIZES: Record<ButtonSize, string> = {
  lg: 'px-8 py-4 text-lg',
  md: 'px-6 py-3 text-base',
  sm: 'px-4 py-2 text-sm',
};

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  fullWidth?: boolean;
  leadingIcon?: ReactNode;
  trailingIcon?: ReactNode;
}

export function Button({
  children,
  className,
  fullWidth = false,
  leadingIcon,
  size = 'md',
  trailingIcon,
  type = 'button',
  variant = 'primary',
  ...rest
}: ButtonProps): React.JSX.Element {
  return (
    <button
      type={type}
      className={cn(
        'inline-flex items-center justify-center gap-2 rounded-2xl font-semibold whitespace-nowrap',
        // `duration-200` on everything rather than colours alone, so the shadow and the
        // lift travel together; without it the shadow snaps while the surface eases.
        'transition-all duration-200 ease-out',
        'hover:-translate-y-px active:translate-y-0 active:duration-75',
        /*
         * A disabled button must not pretend to respond, and must not look broken either.
         *
         * This was `opacity-50`, which on a solid variant produces a pale wash of its own
         * colour -- a half-transparent blue Save reads as something that failed to render
         * rather than as a control that is not ready yet. Stating the surface instead gives
         * every variant the same unmistakably inert grey.
         *
         * The `disabled:` variants win over the base colours whatever the class order,
         * because `:disabled` adds specificity -- which matters here, since `cn` is a plain
         * joiner with no tailwind-merge to resolve conflicts.
         */
        'disabled:pointer-events-none disabled:cursor-not-allowed disabled:shadow-none',
        'disabled:border-line-300 disabled:bg-surface-subtle disabled:text-ink-400',
        VARIANTS[variant],
        SIZES[size],
        fullWidth && 'w-full',
        className,
      )}
      {...rest}
    >
      {leadingIcon}
      {children}
      {trailingIcon}
    </button>
  );
}

export interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  /** Required — icon-only controls carry no visible text. */
  label: string;
}

export function IconButton({
  children,
  className,
  label,
  type = 'button',
  ...rest
}: IconButtonProps): React.JSX.Element {
  return (
    <button
      type={type}
      aria-label={label}
      title={label}
      className={cn(
        'inline-flex items-center justify-center rounded-lg p-2',
        'transition-all duration-200 ease-out',
        // Scale rather than lift: an icon button is usually inside a dense row, where a
        // vertical nudge would jostle its neighbours.
        'hover:bg-brand-50 hover:text-brand-600 active:scale-95',
        'disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50',
        className,
      )}
      {...rest}
    >
      {children}
    </button>
  );
}
