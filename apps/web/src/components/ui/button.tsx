import type { ButtonHTMLAttributes, ReactNode } from 'react';

import { cn } from '@/lib/cn';

export type ButtonVariant =
  'primary' | 'secondary' | 'ghost' | 'onBrand' | 'success' | 'danger' | 'subtle';

export type ButtonSize = 'sm' | 'md' | 'lg';

const VARIANTS: Record<ButtonVariant, string> = {
  danger: 'border border-line-400 bg-white text-ink-800 hover:bg-danger-50 hover:border-danger-500',
  ghost: 'text-brand-500 hover:bg-brand-50',
  onBrand: 'bg-white text-brand-500 hover:bg-brand-50',
  primary: 'bg-brand-500 text-white hover:bg-brand-600 active:bg-brand-700',
  secondary: 'border border-line-400 bg-white text-ink-800 hover:bg-surface-subtle',
  subtle: 'bg-surface-subtle text-ink-700 hover:bg-line-200',
  success: 'bg-success-500 text-white hover:bg-success-600',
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
        'transition-colors disabled:cursor-not-allowed disabled:opacity-50',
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
        'inline-flex items-center justify-center rounded-lg p-2 transition-colors',
        'hover:bg-surface-subtle disabled:cursor-not-allowed disabled:opacity-50',
        className,
      )}
      {...rest}
    >
      {children}
    </button>
  );
}
