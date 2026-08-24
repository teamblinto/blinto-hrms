import { useId } from 'react';

import chevronDown from '@/assets/icons/chevron-down-muted.svg';
import closeMuted from '@/assets/icons/close-muted.svg';
import { cn } from '@/lib/cn';

import { Icon } from './icon';
import type { SelectOption } from './input';

export interface FilterSelectProps {
  /** Shown inside the control, e.g. "Department". Also the field's accessible name. */
  label: string;
  /** The empty string means unfiltered. */
  value: string;
  onChange: (value: string) => void;
  options: SelectOption[];
  /** The unfiltered choice, worded for this filter. */
  allLabel?: string;
  className?: string;
  disabled?: boolean;
}

/**
 * A toolbar filter: its label, its current value, and a way to clear it.
 *
 * Built for sitting in a row above a table, which is why it is not the ordinary `Select`.
 * A form field asks a question and expects an answer; a filter reports the state a list is
 * currently in, so the label stays visible next to the value rather than floating above an
 * empty-looking box, and a filter that is doing something says so.
 *
 * Three states, and the middle one is the reason this exists. Unfiltered it is quiet and
 * grey. Filtered it takes a brand tint and grows a clear button, so "why am I only seeing
 * four people" is answerable at a glance instead of by re-reading every control. Focused it
 * shows the same ring as every other control in the application.
 *
 * The element underneath is a real `<select>`, deliberately. A custom listbox would be
 * easier to make ornamental and would cost the things nobody notices until they are gone:
 * type-to-jump, the native picker a phone raises from the bottom of the screen, and screen
 * reader support that works without any of it being reimplemented. Everything here is a
 * shell drawn around a control the platform already provides.
 */
export function FilterSelect({
  allLabel = 'All',
  className,
  disabled = false,
  label,
  onChange,
  options,
  value,
}: FilterSelectProps): React.JSX.Element {
  const id = useId();
  const active = value !== '';

  return (
    <div
      className={cn(
        'group flex items-center gap-2 rounded-2xl border py-1.5 pr-2 pl-3 transition-all duration-200 ease-out',
        // `focus-within`, because the ring belongs to the whole control while the focus
        // lands on the select inside it.
        'focus-within:border-brand-500 focus-within:shadow-[0_0_0_4px_rgb(0_102_255/0.1)]',
        active
          ? 'border-brand-200 bg-brand-50/50'
          : 'border-line-400 bg-white hover:border-brand-200',
        disabled && 'pointer-events-none opacity-60',
        className,
      )}
    >
      {/*
        A real label rather than an `aria-label` on the select. It has to be visible anyway
        -- a filter reading only "Engineering" does not say what has been filtered -- and
        once it is on screen, pointing it at the field costs nothing and makes the text a
        second place to click.
      */}
      <label
        htmlFor={id}
        className={cn(
          'shrink-0 cursor-pointer text-[11px] font-bold tracking-wider uppercase transition-colors',
          active ? 'text-brand-700' : 'text-ink-400',
        )}
      >
        {label}
      </label>

      <div className="relative min-w-0 flex-1">
        <select
          id={id}
          value={value}
          disabled={disabled}
          onChange={(event) => onChange(event.target.value)}
          className={cn(
            // No border or background of its own: the shell above draws the control, and a
            // select with its own edge inside a bordered row reads as a box in a box.
            'w-full cursor-pointer appearance-none truncate border-0 bg-transparent py-1 pr-6 pl-0',
            'text-sm font-semibold focus:outline-none',
            active ? 'text-brand-800' : 'text-ink-800',
          )}
        >
          <option value="">{allLabel}</option>
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>

        <Icon
          src={chevronDown}
          size={14}
          className={cn(
            'pointer-events-none absolute top-1/2 right-1 -translate-y-1/2 transition-transform duration-200',
            'group-hover:translate-y-[calc(-50%+1px)]',
          )}
        />
      </div>

      {/*
        Only when there is something to clear, and it is a button rather than a "back to
        All" option in the list: undoing a filter is one action and should not need the menu
        opened and the right line found.
      */}
      {active ? (
        <button
          type="button"
          onClick={() => onChange('')}
          aria-label={`Clear the ${label.toLowerCase()} filter`}
          className={cn(
            'flex size-5 shrink-0 items-center justify-center rounded-full bg-brand-100/70 transition-colors',
            'hover:bg-brand-200 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand-500',
          )}
        >
          <Icon src={closeMuted} size={10} />
        </button>
      ) : null}
    </div>
  );
}
