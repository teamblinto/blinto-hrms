import type { ComponentProps, InputHTMLAttributes, ReactNode, SelectHTMLAttributes } from 'react';

import chevronDown from '@/assets/icons/chevron-down-muted.svg';
import searchIcon from '@/assets/icons/search.svg';
import { cn } from '@/lib/cn';

import { Icon } from './icon';

/*
 * Shared by input, textarea, and select so a form never looks assembled from parts.
 *
 * The focus treatment is a border *plus* a soft halo. A border alone changing from grey to
 * blue is a two-pixel event that is easy to miss while typing; the halo makes the active
 * field obvious at a glance without the harshness of a full outline, which is what the
 * default focus ring would give.
 */
/**
 * Exported so `PasswordInput` can wear the same clothes.
 *
 * It has to be shared rather than duplicated because `cn` here is a plain joiner with no
 * `tailwind-merge`: two sets of padding utilities would both survive into the class list and
 * the winner would be whichever Tailwind happened to emit last.
 */
export const CONTROL_BASE =
  'w-full rounded-xl border border-line-400 bg-white px-4 py-3 text-base text-ink-800 ' +
  'placeholder:text-ink-400 transition-all duration-200 ease-out ' +
  'hover:border-brand-200 hover:bg-brand-50/20 ' +
  'focus:border-brand-500 focus:bg-white focus:shadow-[0_0_0_4px_rgb(0_102_255/0.1)] focus:outline-none ' +
  'disabled:cursor-not-allowed disabled:border-line-300 disabled:bg-surface-subtle disabled:text-ink-400';

export type InputProps = InputHTMLAttributes<HTMLInputElement>;

export function Input({ className, type = 'text', ...rest }: InputProps): React.JSX.Element {
  return <input type={type} className={cn(CONTROL_BASE, className)} {...rest} />;
}

// `ComponentProps` rather than the bare attributes so `ref` is accepted: React 19 hands it
// to a function component as an ordinary prop, and the spread below passes it on.
export type TextareaProps = ComponentProps<'textarea'>;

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
    <div className="group relative">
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
      {/*
        The chevron sits inside a `group` so it can respond to the select's own hover --
        the arrow is the part a pointer aims at, and having it stay inert while the field
        lights up looks like two elements rather than one control.
      */}
      <Icon
        src={chevronDown}
        size={16}
        className="pointer-events-none absolute top-1/2 right-4 -translate-y-1/2 transition-transform duration-200 group-hover:translate-y-[calc(-50%+1px)]"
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
          'w-full rounded-xl border border-line-400 bg-white py-2 pr-4 pl-10 text-sm text-ink-800',
          'transition-all duration-200 ease-out placeholder:text-ink-400',
          'hover:border-brand-200',
          'focus:border-brand-500 focus:shadow-[0_0_0_4px_rgb(0_102_255/0.1)] focus:outline-none',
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
    <label
      className={cn('group inline-flex cursor-pointer items-center gap-2 text-base', className)}
    >
      <input
        type="radio"
        className="size-4 accent-brand-500 transition-transform duration-150 active:scale-90"
        {...rest}
      />
      <span className="text-ink-800 transition-colors duration-150 group-hover:text-brand-700">
        {label}
      </span>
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
        'inline-flex h-6 w-11 shrink-0 items-center rounded-full p-0.5',
        'transition-colors duration-200 ease-out',
        checked ? 'bg-brand-500 hover:bg-brand-600' : 'bg-line-400 hover:bg-ink-400',
        className,
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          // A slightly longer travel than the colour change, on the soft curve, so the
          // knob appears to carry momentum into its stop.
          'size-5 rounded-full bg-white shadow-card transition-transform duration-200 ease-out',
          checked && 'translate-x-5',
        )}
      />
    </button>
  );
}
