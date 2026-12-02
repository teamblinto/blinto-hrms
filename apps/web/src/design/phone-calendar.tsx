import { fmt, type HolidayLookup, isOff, isWeekend } from '@repo/domain';
import type { IsoDate } from '@repo/types';
import { Link } from 'react-router-dom';

import { cn } from '@/lib/cn';

import { Avatar, type AvatarPerson } from './avatar';
import { Icon } from './icons';
import { monthWeeks } from './calendar-days';

/** One line of the day list: dot class, title, text, optional person and link (mobile.js:17). */
export interface PhoneCalItem {
  c: string;
  t: string;
  s: string;
  person?: AvatarPerson;
  href?: string;
}

const LONG: Intl.DateTimeFormatOptions = { weekday: 'long', month: 'long', day: 'numeric' };

/** `phoneCal(month, items)` (mobile.js:18-25): a dot grid and the selected day's list. */
export function PhoneCalendar({
  month,
  today,
  selected,
  onSelect,
  items,
  holidays,
}: {
  month: string;
  today: IsoDate;
  /** The chosen day; ignored unless it is in `month`. */
  selected: IsoDate;
  onSelect: (d: IsoDate) => void;
  items: (d: IsoDate) => readonly PhoneCalItem[];
  holidays: HolidayLookup;
}): React.JSX.Element {
  const all = monthWeeks(month);
  const inMonth = all.filter((d) => d.startsWith(month));
  const sel = selected.startsWith(month)
    ? selected
    : today.startsWith(month)
      ? today
      : (inMonth.find((d) => items(d).length) ?? `${month}-01`);
  const list = items(sel);

  return (
    <div className="pcal">
      <div className="pgrid">
        {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((x, i) => (
          <span key={i} className="pdow" aria-hidden="true">
            {x}
          </span>
        ))}
        {all.map((d) => {
          const it = items(d);
          const out = !d.startsWith(month);
          const dots = [...new Set(it.map((x) => x.c))].slice(0, 3);

          return (
            <button
              key={d}
              type="button"
              className={cn(out && 'out', isOff(d, holidays) && 'off', d === today && 'now')}
              aria-pressed={d === sel}
              disabled={out}
              aria-label={`${fmt(d, LONG)}, ${it.length === 1 ? '1 item' : `${it.length} items`}`}
              onClick={() => {
                onSelect(d);
              }}
            >
              <span>{Number(d.slice(8))}</span>
              <em>{out ? null : dots.map((c) => <i key={c} className={c} />)}</em>
            </button>
          );
        })}
      </div>
      <div className="pday" aria-live="polite">
        <h3>{fmt(sel, LONG)}</h3>
        {list.length ? (
          <ul>
            {list.map((x, i) => {
              const inner = (
                <>
                  {x.person ? <Avatar person={x.person} /> : <i className={cn('pbar', x.c)} />}
                  <span>
                    <b>{x.t}</b>
                    <small>{x.s}</small>
                  </span>
                  {x.href ? <Icon name="chevright" size={16} /> : null}
                </>
              );

              return (
                <li key={`${x.t}${i}`}>
                  {x.href ? <Link to={x.href}>{inner}</Link> : <div>{inner}</div>}
                </li>
              );
            })}
          </ul>
        ) : (
          <p>{isWeekend(sel) ? 'Weekend. Nothing scheduled.' : 'Nothing scheduled.'}</p>
        )}
      </div>
    </div>
  );
}
