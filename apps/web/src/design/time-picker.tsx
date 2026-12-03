import { clock, pad2, parseTime, toMinutes } from '@repo/domain';
import { useCallback, useLayoutEffect, useRef, useState } from 'react';

import { useNowMinutes } from '@/lib/clock';

import { Button } from './button';
import { useField } from './field-context';
import { normalizeTime } from './messages';
import { Icon } from './icons';
import { leavesContainer, useDismiss } from './use-dismiss';

export interface TimePickerProps {
  /** The typed text, e.g. "8:40 AM". Validate with `isTime` (message `MESSAGES.time`). */
  value: string;
  onChange: (text: string) => void;
  /** Shown as the placeholder and picked by Done on an empty box (timepicker.js:12). */
  def?: string;
  name?: string;
  disabled?: boolean;
  required?: boolean;
  onBlur?: () => void;
}

type Key = 'h' | 'm' | 'p';
const COLS: readonly [Key, string, readonly (number | string)[]][] = [
  ['h', 'Hour', Array.from({ length: 12 }, (_, i) => i + 1)],
  ['m', 'Minute', Array.from({ length: 60 }, (_, i) => i)],
  ['p', 'AM or PM', ['AM', 'PM']],
];

/**
 * Tasky time field (timepicker.js): type a time ("840am", "20:40") or pick hour, minute and
 * AM/PM from columns; Now and Done in the footer. Escape closes the menu, not the dialog.
 */
export function TimePicker({
  value,
  onChange,
  def = '8:30 AM',
  name,
  disabled,
  required,
  onBlur,
}: TimePickerProps): React.JSX.Element {
  const field = useField();
  const now = useNowMinutes();
  const wrap = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const focusAt = useRef(false);
  const [open, setOpen] = useState(false);

  const has = !!parseTime(value);
  const m = toMinutes(parseTime(has ? value : def) || '08:30');
  const sel: Record<Key, string> = {
    h: String(Math.floor(m / 60) % 12 || 12),
    m: String(m % 60),
    p: m >= 720 ? 'PM' : 'AM',
  };

  const close = useCallback((focus = false) => {
    setOpen(false);
    if (focus) input.current?.focus();
  }, []);
  useDismiss(wrap, open, close);

  // Keep each column scrolled to its mark (timepicker.js:27-33).
  useLayoutEffect(() => {
    const p = pop.current;
    if (!open || !p) return;
    p.querySelectorAll<HTMLElement>('.tpcol').forEach((c) => {
      const at = c.querySelector<HTMLElement>('[data-at]');
      if (at) c.scrollTop = at.offsetTop - 64;
    });
    if (focusAt.current) {
      focusAt.current = false;
      p.querySelector<HTMLElement>('[data-at]')?.focus();
    }
  }, [open, value]);

  useLayoutEffect(() => {
    if (open) pop.current?.scrollIntoView?.({ block: 'nearest' });
  }, [open]);

  const pickPart = (k: Key, v: string) => {
    const s = { ...sel, [k]: v };
    onChange(`${s.h}:${pad2(Number(s.m))} ${s.p}`);
  };

  const onOptionKey = (e: React.KeyboardEvent<HTMLButtonElement>, k: Key) => {
    const o = e.currentTarget;
    const c = o.parentElement;
    if (!c) return;
    const sib = (x: Element | null | undefined) => x?.querySelector<HTMLElement>('[data-at]');
    const go = {
      ArrowDown: o.nextElementSibling,
      ArrowUp: o.previousElementSibling,
      Home: c.firstElementChild,
      End: c.lastElementChild,
      ArrowRight: sib(c.nextElementSibling),
      ArrowLeft: sib(c.previousElementSibling),
    }[e.key] as HTMLElement | null | undefined;
    if (go) {
      e.preventDefault();
      if (go.parentElement === c && go.dataset.v) pickPart(k, go.dataset.v);
      go.focus();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (o.dataset.v) pickPart(k, o.dataset.v);
      close(true);
    }
  };

  return (
    <div
      ref={wrap}
      className="tp"
      data-def={def}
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
      <input
        ref={input}
        type="text"
        className="inp"
        data-time=""
        autoComplete="off"
        role="combobox"
        aria-haspopup="dialog"
        aria-expanded={open}
        id={field?.id}
        aria-describedby={field?.errId}
        aria-invalid={field?.invalid}
        name={name}
        required={required}
        disabled={disabled}
        placeholder={`e.g. ${def}`}
        value={value}
        onChange={(e) => {
          onChange(e.currentTarget.value);
        }}
        onClick={() => {
          if (!open) setOpen(true);
        }}
        onBlur={(e) => {
          const t = normalizeTime(e.currentTarget.value);
          if (t && t !== value) onChange(t);
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            focusAt.current = true;
            if (open) pop.current?.querySelector<HTMLElement>('[data-at]')?.focus();
            else setOpen(true);
          } else if (e.key === 'Enter' && open) {
            e.preventDefault();
            if (has) close(true);
          }
        }}
      />
      <button
        type="button"
        className="tpbtn"
        tabIndex={-1}
        aria-label="Choose a time"
        disabled={disabled}
        onClick={() => {
          if (open) close(true);
          else {
            setOpen(true);
            input.current?.focus();
          }
        }}
      >
        <Icon name="timesheet" size={16} />
      </button>
      <div ref={pop} className="tpop" role="dialog" aria-label="Choose a time" hidden={!open}>
        {open ? (
          <>
            <div className="tpcols">
              {COLS.map(([k, label, list]) => (
                <div key={k} className="tpcol" role="listbox" aria-label={label} data-k={k}>
                  {list.map((v) => {
                    const on = String(v) === sel[k];

                    return (
                      <button
                        key={v}
                        type="button"
                        role="option"
                        tabIndex={-1}
                        data-v={v}
                        aria-selected={on && has}
                        data-at={on ? '' : undefined}
                        onClick={(e) => {
                          pickPart(k, String(v));
                          e.currentTarget.focus();
                        }}
                        onKeyDown={(e) => {
                          onOptionKey(e, k);
                        }}
                      >
                        {k === 'm' ? pad2(Number(v)) : v}
                      </button>
                    );
                  })}
                </div>
              ))}
            </div>
            <div className="tpfoot">
              <Button
                cls="sm"
                onClick={() => {
                  onChange(clock(now));
                }}
              >
                Now
              </Button>
              <Button
                cls="sm pri"
                onClick={() => {
                  if (!has) onChange(def);
                  close(true);
                }}
              >
                Done
              </Button>
            </div>
          </>
        ) : null}
      </div>
    </div>
  );
}
