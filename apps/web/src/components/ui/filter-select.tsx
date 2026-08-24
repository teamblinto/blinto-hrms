import chevronDown from '@/assets/icons/chevron-down-muted.svg';
import closeMuted from '@/assets/icons/close-muted.svg';
import { cn } from '@/lib/cn';

import { Icon } from './icon';
import type { SelectOption } from './input';

export interface FilterSelectProps {
  /**
   * The accessible name, when nothing else supplies one.
   *
   * Applied as `aria-label`, so it is for the case where the filter stands alone and its
   * value is the only visible text. Leave it out when the caller prints its own
   * `<label htmlFor={id}>` -- an `aria-label` would then override the label a sighted
   * reader can see, which is how the two end up disagreeing.
   *
   * One or the other. An empty string is neither, and leaves the control nameless.
   */
  label?: string;
  /**
   * Set on the `select`, so a visible `<label htmlFor>` outside can point at it.
   *
   * That association is what makes the printed word part of the control rather than text
   * that happens to sit beside it: it is announced as the field's name, and clicking it
   * focuses the field.
   */
  id?: string;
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
 * A toolbar filter: the current value, and a way to clear it.
 *
 * The visible label, if there is to be one, belongs to the caller -- printed beside the
 * control and pointed at it with `htmlFor`. Standing alone, the value carries the meaning
 * on its own ("All departments", then "Engineering") and `label` supplies the name for
 * everybody who cannot see it.
 *
 * Sized to sit beside `SearchInput` -- the same `rounded-2xl`, the same border, the same
 * `text-sm`, and padding that lands on the same height -- so a row of them reads as one
 * toolbar rather than as two controls that happen to be adjacent. All the padding is on the
 * shell and none on the `select` inside it, because the two sets would add up and make this
 * the taller of the pair by a few pixels.
 *
 * Two states, and the second is why this is not the ordinary `Select`. Unfiltered it is
 * quiet and grey. Filtered it takes a brand tint and grows a clear button, so "why am I
 * only seeing four people" is answerable at a glance rather than by re-reading every
 * control on the page.
 *
 * The element underneath is a real `<select>`, deliberately. A custom listbox would be
 * easier to make ornamental and would cost the things nobody notices until they are gone:
 * type-to-jump, the native picker a phone raises from the bottom of the screen, and screen
 * reader support that works without any of it being reimplemented.
 */
export function FilterSelect({
  allLabel = 'All',
  className,
  disabled = false,
  id,
  label,
  onChange,
  options,
  value,
}: FilterSelectProps): React.JSX.Element {
  const active = value !== '';
  // Empty is not a name. Passing `aria-label=""` silences the element instead of naming it,
  // so anything falsy is treated as "the caller labels this themselves".
  const accessibleName = label && label.trim().length > 0 ? label : undefined;

  return (
    <div
      className={cn(
        'group relative flex items-center rounded-2xl border transition-all duration-200 ease-out',
        // `focus-within`, because the ring belongs to the whole control while the focus
        // itself lands on the select inside it.
        'focus-within:border-brand-500 focus-within:shadow-[0_0_0_4px_rgb(0_102_255/0.1)]',
        active
          ? 'border-brand-200 bg-brand-50/60 hover:border-brand-500'
          : 'border-line-400 bg-white hover:border-brand-200',
        disabled && 'pointer-events-none opacity-60',
        className,
      )}
    >
      <select
        id={id}
        aria-label={accessibleName}
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
        className={cn(
          // Every edge of its own removed: the shell above draws the control, and a select
          // with its own border inside a bordered row is a box in a box. The padding lives
          // here rather than on the shell so the whole width stays clickable, and the right
          // side leaves room for the chevron and, when there is one, the clear button.
          'w-full min-w-0 cursor-pointer appearance-none truncate border-0 bg-transparent outline-none',
          'py-2 pl-4 text-sm leading-5',
          active ? 'pr-14 font-semibold text-brand-800' : 'pr-9 font-medium text-ink-800',
        )}
      >
        <option value="">{allLabel}</option>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>

      {/*
        Both trailing controls are absolute, so neither takes part in the flex row and the
        select keeps the full width for its text. The chevron shifts a hair on hover with the
        rest of the control, which is what stops it reading as a separate element sitting on
        top of one.
      */}
      <Icon
        src={chevronDown}
        size={14}
        className={cn(
          'pointer-events-none absolute top-1/2 -translate-y-1/2 transition-transform duration-200',
          'group-hover:translate-y-[calc(-50%+1px)]',
          active ? 'right-9' : 'right-3.5',
        )}
      />

      {/*
        Only when there is something to clear, and a button rather than a "back to All" line
        in the menu: undoing a filter is one action and should not need the list opened and
        the right entry found.
      */}
      {active ? (
        <button
          type="button"
          onClick={() => onChange('')}
          // Named after the filter when there is a name to use, and plainly when there is
          // not -- "Clear the  filter" with a hole in it is worse than either.
          aria-label={
            accessibleName ? `Clear the ${accessibleName.toLowerCase()} filter` : 'Clear the filter'
          }
          className={cn(
            'absolute top-1/2 right-2.5 flex size-5 -translate-y-1/2 items-center justify-center',
            'rounded-full bg-brand-100/80 transition-colors duration-200',
            'hover:bg-brand-200 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand-500',
          )}
        >
          <Icon src={closeMuted} size={10} />
        </button>
      ) : null}
    </div>
  );
}
