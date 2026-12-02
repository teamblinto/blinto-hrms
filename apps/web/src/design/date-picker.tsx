import { addDays, fmt, isOff } from '@repo/domain';
import type { IsoDate } from '@repo/types';
import { useCallback, useLayoutEffect, useRef, useState } from 'react';

import { useToday } from '@/lib/clock';
import { cn } from '@/lib/cn';
import { useHolidays } from '@/lib/holidays';

import { useField } from './field-context';
import { Icon } from './icons';
import { leavesContainer, useDismiss } from './use-dismiss';

export interface DatePickerProps {
  value: IsoDate;
  onChange: (date: IsoDate) => void;
  /** Days before this are disabled. */
  min?: IsoDate | undefined;
  /** The range to highlight, from the sibling start/end fields (datepicker.js:24). */
  rangeFrom?: IsoDate | undefined;
  rangeTo?: IsoDate | undefined;
  name?: string;
  disabled?: boolean;
  required?: boolean;
  onBlur?: () => void;
}

const LONG: Intl.DateTimeFormatOptions = {
  weekday: 'long',
  month: 'long',
  day: 'numeric',
  year: 'numeric',
};

const monthOf = (d: IsoDate): string => d.slice(0, 7);
const shiftMonth = (month: string, n: number): string => {
  const [y = 0, m = 1] = month.split('-').map(Number);

  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
};

/**
 * Tasky date field (datepicker.js): a hidden input keeps the ISO date, the button shows it
 * ("Select date" when empty) and opens a Monday-first month grid. Holidays are named in each
 * day's label and greyed like weekends. Arrows move by day/week, Escape closes the grid only.
 */
export function DatePicker({
  value,
  onChange,
  min,
  rangeFrom,
  rangeTo,
  name,
  disabled,
  required,
  onBlur,
}: DatePickerProps): React.JSX.Element {
  const field = useField();
  const today = useToday();
  const wrap = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [cur, setCur] = useState<IsoDate>(today);

  const close = useCallback((focus = false) => {
    setOpen(false);
    if (focus) button.current?.focus();
  }, []);
  useDismiss(wrap, open, close);

  return (
    <div
      ref={wrap}
      className="dp"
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
        type="hidden"
        className="inp"
        name={name}
        value={value}
        required={required}
        aria-describedby={field?.errId}
        aria-invalid={field?.invalid}
      />
      <button
        ref={button}
        type="button"
        id={field?.id}
        className="dpbtn"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-describedby={field?.errId}
        disabled={disabled}
        onClick={() => {
          if (open) {
            close(true);
          } else {
            setCur(value ? value : (min ?? today));
            setOpen(true);
          }
        }}
      >
        <Icon name="calendar" size={15} />
        <span className={value ? '' : 'ph'}>
          {value
            ? fmt(value, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })
            : 'Select date'}
        </span>
      </button>
      {open ? (
        <DateGrid
          cur={cur}
          setCur={setCur}
          value={value}
          min={min}
          rangeFrom={rangeFrom}
          rangeTo={rangeTo}
          today={today}
          pick={(d) => {
            onChange(d);
            close(true);
          }}
        />
      ) : (
        <div className="dpop" role="dialog" aria-label="Choose a date" hidden />
      )}
    </div>
  );
}

function DateGrid({
  cur,
  setCur,
  value,
  min,
  rangeFrom,
  rangeTo,
  today,
  pick,
}: {
  cur: IsoDate;
  setCur: (d: IsoDate) => void;
  value: IsoDate;
  min: IsoDate | undefined;
  rangeFrom: IsoDate | undefined;
  rangeTo: IsoDate | undefined;
  today: IsoDate;
  pick: (d: IsoDate) => void;
}): React.JSX.Element {
  const pop = useRef<HTMLDivElement>(null);
  const focusDay = useRef(true);
  const [month, setMonth] = useState(monthOf(cur));
  const [right, setRight] = useState(false);
  const start = `${month}-01`;
  const pad = (new Date(`${start}T00:00:00Z`).getUTCDay() + 6) % 7;
  const six = Array.from({ length: 42 }, (_, i) => addDays(start, i - pad));
  const days = six.slice(35).some((d) => d.startsWith(month)) ? six : six.slice(0, 35);
  const holidays = useHolidays(days[0] ?? start, days[days.length - 1] ?? start);
  const inRange = (d: IsoDate) => !!rangeFrom && !!rangeTo && d >= rangeFrom && d <= rangeTo;

  useLayoutEffect(() => {
    const p = pop.current;
    if (!p) return;
    setRight(p.getBoundingClientRect().right > innerWidth - 8);
    p.scrollIntoView?.({ block: 'nearest' });
  }, []);

  useLayoutEffect(() => {
    if (!focusDay.current) return;
    pop.current?.querySelector<HTMLElement>(`[data-d="${cur}"]`)?.focus({ preventScroll: true });
  }, [cur]);

  const move = (n: number) => {
    const m = shiftMonth(month, n);
    focusDay.current = false;
    setMonth(m);
  };

  return (
    <div ref={pop} className={cn('dpop', right && 'r')} role="dialog" aria-label="Choose a date">
      <div className="dphead">
        <button
          type="button"
          className="iconbtn sm"
          aria-label="Previous month"
          onClick={() => {
            move(-1);
          }}
        >
          <Icon name="chevleft" size={16} />
        </button>
        <b aria-live="polite">{fmt(start, { month: 'long', year: 'numeric' })}</b>
        <button
          type="button"
          className="iconbtn sm"
          aria-label="Next month"
          onClick={() => {
            move(1);
          }}
        >
          <Icon name="chevright" size={16} />
        </button>
      </div>
      <div className="dpgrid">
        {['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'].map((x) => (
          <span key={x}>{x}</span>
        ))}
        {days.map((d) => {
          const holiday = holidays.get(d);

          return (
            <button
              key={d}
              type="button"
              data-d={d}
              tabIndex={d === cur ? 0 : -1}
              className={cn(
                !d.startsWith(month) && 'out',
                isOff(d, holidays) && 'off',
                inRange(d) && 'rng',
                d === value && 'sel',
                d === today && 'now',
              )}
              aria-label={`${fmt(d, LONG)}${holiday ? `, ${holiday}` : ''}`}
              aria-current={d === value ? 'date' : undefined}
              disabled={!!min && d < min}
              onClick={() => {
                pick(d);
              }}
              onKeyDown={(e) => {
                const n = ({ ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 } as const)[
                  e.key as 'ArrowLeft'
                ];
                if (!n) return;
                e.preventDefault();
                const next = addDays(d, n);
                focusDay.current = true;
                setMonth(monthOf(next));
                setCur(next);
              }}
            >
              {Number(d.slice(8))}
            </button>
          );
        })}
      </div>
    </div>
  );
}
