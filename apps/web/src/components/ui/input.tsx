import type {
  InputHTMLAttributes,
  ReactNode,
  SelectHTMLAttributes,
  TextareaHTMLAttributes,
} from 'react';

import chevronDown from '@/assets/icons/chevron-down-muted.svg';
import searchIcon from '@/assets/icons/search.svg';
import { cn } from '@/lib/cn';

import { Icon } from './icon';

const CONTROL_BASE =
  'w-full rounded-lg border border-line-400 bg-white px-4 py-3 text-base text-ink-800 ' +
  'placeholder:text-ink-400 transition-colors hover:border-brand-200 ' +
  'focus:border-brand-500 focus:outline-none disabled:cursor-not-allowed disabled:bg-surface-subtle';

export type InputProps = InputHTMLAttributes<HTMLInputElement>;

export function Input({ className, type = 'text', ...rest }: InputProps): React.JSX.Element {
  return <input type={type} className={cn(CONTROL_BASE, className)} {...rest} />;
}

export type TextareaProps = TextareaHTMLAttributes<HTMLTextAreaElement>;

export function Textarea({ className, rows = 4, ...rest }: TextareaProps): React.JSX.Element {
  return <textarea rows={rows} className={cn(CONTROL_BASE, 'resize-y', className)} {...rest} />;
}

export interface SelectOption {
  label: string;
  value: string;
}

export interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  options: SelectOption[];
  placeholder?: string;
}

export function Select({
  className,
  options,
  placeholder,
  ...rest
}: SelectProps): React.JSX.Element {
  return (
    <div className="relative">
      <select
        className={cn(
          CONTROL_BASE,
          'appearance-none pr-11',
          !rest.value && 'text-ink-400',
          className,
        )}
        {...rest}
      >
        {placeholder ? <option value="">{placeholder}</option> : null}
        {options.map((option) => (
          <option key={option.value} value={option.value} className="text-ink-800">
            {option.label}
          </option>
        ))}
      </select>
      <Icon
        src={chevronDown}
        size={16}
        className="pointer-events-none absolute top-1/2 right-4 -translate-y-1/2"
      />
    </div>
  );
}

export interface SearchInputProps extends Omit<InputProps, 'type'> {
  /** Visible label is omitted in the design, so an accessible name is required. */
  label: string;
  containerClassName?: string;
}

export function SearchInput({
  className,
  containerClassName,
  label,
  placeholder = 'Search',
  ...rest
}: SearchInputProps): React.JSX.Element {
  return (
    <div className={cn('relative', containerClassName)}>
      <Icon
        src={searchIcon}
        size={14}
        className="pointer-events-none absolute top-1/2 left-4 -translate-y-1/2"
      />
      <input
        type="search"
        aria-label={label}
        placeholder={placeholder}
        className={cn(
          'w-full rounded-2xl border border-line-400 bg-white py-2 pr-4 pl-10 text-sm text-ink-800',
          'placeholder:text-ink-200 focus:border-brand-500 focus:outline-none',
          className,
        )}
        {...rest}
      />
    </div>
  );
}

export interface RadioProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> {
  label: ReactNode;
}

export function Radio({ className, label, ...rest }: RadioProps): React.JSX.Element {
  return (
    <label className={cn('inline-flex cursor-pointer items-center gap-2 text-base', className)}>
      <input
        type="radio"
        className="size-4 accent-brand-500 focus-visible:outline-2 focus-visible:outline-brand-500"
        {...rest}
      />
      <span className="text-ink-800">{label}</span>
    </label>
  );
}

export interface ToggleProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  className?: string;
}

/** Switch used by "Schedule for Later" in the broadcast dialog. */
export function Toggle({ checked, className, label, onChange }: ToggleProps): React.JSX.Element {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={cn(
        'inline-flex h-6 w-11 shrink-0 items-center rounded-full p-0.5 transition-colors',
        checked ? 'bg-brand-500' : 'bg-line-400',
        className,
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          'size-5 rounded-full bg-white shadow-sm transition-transform',
          checked && 'translate-x-5',
        )}
      />
    </button>
  );
}
