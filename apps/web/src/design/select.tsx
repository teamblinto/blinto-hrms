import { useCallback, useLayoutEffect, useRef, useState } from 'react';

import { cn } from '@/lib/cn';

import { useField } from './field-context';
import { Icon } from './icons';
import { leavesContainer, useDismiss } from './use-dismiss';

export interface SelectOption {
  value: string;
  label: string;
}

export interface SelectProps {
  options: readonly (SelectOption | string)[];
  value: string;
  onChange: (value: string) => void;
  /** The empty option's text (`ph`), shown greyed while nothing is chosen. */
  placeholder?: string;
  /** Accessible name; defaults to the surrounding `Field` label, else "Options". */
  label?: string;
  /** Filter variant (`selsm`): smaller, and the empty option can be picked. */
  filter?: boolean;
  /** The prototype's `data-filter` key on the native select (tasky.css targets `lemp`). */
  dataFilter?: string;
  name?: string;
  disabled?: boolean;
  required?: boolean;
  onBlur?: () => void;
  className?: string;
}

const norm = (o: SelectOption | string): SelectOption =>
  typeof o === 'string' ? { value: o, label: o } : o;

/**
 * Tasky dropdown (select.js). A hidden native select still holds the value (forms, CSS
 * `:has(select[aria-invalid])`); a button shows it and opens a listbox. Keyboard: Down/Up
 * opens, arrows/Home/End move, Enter/Space pick, typing jumps, Escape closes without
 * closing the dialog around it, Tab closes.
 */
export function Select({
  options,
  value,
  onChange,
  placeholder,
  label,
  filter = false,
  dataFilter,
  name,
  disabled,
  required,
  onBlur,
  className,
}: SelectProps): React.JSX.Element {
  const field = useField();
  const all = [
    ...(placeholder === undefined ? [] : [{ value: '', label: placeholder }]),
    ...options.map(norm),
  ];
  const shown = all.filter((o) => o.value !== '' || filter);
  const current = all.find((o) => o.value === value);
  const name_ = label ?? field?.label ?? 'Options';

  const wrap = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const typed = useRef({ text: '', timer: 0 });
  const [open, setOpen] = useState(false);
  const [place, setPlace] = useState<{ r: boolean; up: boolean; max?: number }>({
    r: false,
    up: false,
  });

  const close = useCallback((focus = false) => {
    setOpen(false);
    if (focus) button.current?.focus();
  }, []);
  useDismiss(wrap, open, close);

  // Open downward; scroll the page to make room or shorten the list; open upward only when
  // neither works (select.js:33-39).
  useLayoutEffect(() => {
    const p = pop.current;
    const b = button.current;
    if (!open || !p || !b) return;
    const r = p.getBoundingClientRect();
    const next: typeof place = { r: r.right > innerWidth - 8, up: false };
    if (r.bottom > innerHeight - 8) {
      const need = r.bottom - innerHeight + 8;
      const room = document.documentElement.scrollHeight - innerHeight - scrollY;
      if (room > 0) scrollBy(0, Math.min(need, room));
      const below = innerHeight - b.getBoundingClientRect().bottom - 12;
      if (below < r.height) {
        if (below >= 160) next.max = below;
        else if (b.getBoundingClientRect().top > r.height + 16) next.up = true;
      }
    }
    setPlace(next);
    (
      p.querySelector<HTMLElement>('[aria-selected=true]') ?? p.querySelector<HTMLElement>('button')
    )?.focus({
      preventScroll: true,
    });
  }, [open]);

  const pick = useCallback(
    (v: string) => {
      onChange(v);
      close(true);
    },
    [onChange, close],
  );

  // One handler for every option, keyed by `data-i` (select.js:53-66).
  const onOptionKey = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const o = (e.target as HTMLElement).closest<HTMLElement>('[role=option]');
    if (!o) return;
    const list = [...e.currentTarget.querySelectorAll<HTMLElement>('[role=option]')];
    const i = list.indexOf(o);
    const n = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: list.length - 1 }[e.key];
    if (n !== undefined) {
      e.preventDefault();
      (list[n] ?? o).focus();
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      pick(o.dataset.v ?? '');
    } else if (e.key === 'Tab') {
      close(true);
    } else if (e.key.length === 1) {
      const t = typed.current;
      clearTimeout(t.timer);
      t.text += e.key.toLowerCase();
      t.timer = window.setTimeout(() => {
        t.text = '';
      }, 600);
      list.find((x) => x.textContent.trim().toLowerCase().startsWith(t.text))?.focus();
    }
  };

  return (
    <div
      ref={wrap}
      className={cn('selw', filter && 'selsm', className)}
      onKeyDown={(e) => {
        if (open && e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          close(true);
        }
      }}
      onBlur={(e) => {
        if (open && leavesContainer(e)) close();
        if (leavesContainer(e)) onBlur?.();
      }}
    >
      <select
        className="inp selnative"
        tabIndex={-1}
        aria-hidden="true"
        id={field?.id}
        name={name}
        data-filter={dataFilter}
        value={value}
        disabled={disabled}
        required={required}
        aria-invalid={field?.invalid}
        onChange={(e) => {
          onChange(e.currentTarget.value);
        }}
        onFocus={() => button.current?.focus()}
      >
        {all.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      <button
        ref={button}
        type="button"
        className="selbtn"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`${name_.replace(/\s+/g, ' ')}: ${current?.label ?? ''}`}
        aria-describedby={field?.errId}
        disabled={disabled}
        onClick={() => {
          if (open) close(true);
          else setOpen(true);
        }}
        onKeyDown={(e) => {
          if (!open && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
            e.preventDefault();
            setOpen(true);
          }
        }}
      >
        <span className={value ? '' : 'ph'}>{current?.label ?? ''}</span>
        <Icon name="chevdown" size={14} />
      </button>
      <div
        ref={pop}
        className={cn('selpop', place.r && 'r', place.up && 'up')}
        role="listbox"
        aria-label={name_}
        hidden={!open}
        style={place.max ? { maxHeight: place.max } : undefined}
        onKeyDown={onOptionKey}
        onClick={(e) => {
          const o = (e.target as HTMLElement).closest<HTMLElement>('[role=option]');
          if (o) pick(o.dataset.v ?? '');
        }}
      >
        {open
          ? shown.map((o) => (
              <button
                key={o.value}
                type="button"
                role="option"
                tabIndex={-1}
                data-v={o.value}
                aria-selected={o.value === value}
              >
                <span>{o.label}</span>
                {o.value === value ? <Icon name="check" size={16} /> : null}
              </button>
            ))
          : null}
      </div>
    </div>
  );
}
