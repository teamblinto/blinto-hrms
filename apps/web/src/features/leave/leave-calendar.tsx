import { fmt, isOff, isWeekend, leaveTypeName, range, statusText } from '@repo/domain';
import type { IsoDate, TeamCalendarEntry } from '@repo/types';
import { useState } from 'react';
import { Link } from 'react-router-dom';

import { Avatar } from '@/design/avatar';
import { Icon } from '@/design/icons';
import { Keys } from '@/design/keys';
import { MonthGrid } from '@/design/month-grid';
import { PhoneCalendar, type PhoneCalItem } from '@/design/phone-calendar';
import { tip } from '@/design/tip';
import { useToday } from '@/lib/clock';
import { cn } from '@/lib/cn';
import { useHolidays } from '@/lib/holidays';

import { useTeamCalendar } from './api';

const firstName = (name: string): string => name.replace(/^Md /, '').split(' ')[0] ?? name;
const shift = (month: string, n: number): string => {
  const [y = 0, m = 1] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
};

/** `leaveCal(title, list, month, focus)` (charts.js:62-70): the team leave calendar card. */
export function LeaveCalendar({
  title,
  month: initial,
  focus = '',
}: {
  title: string;
  month: string;
  /** The request being reviewed (request detail); empty on the queue page. */
  focus?: string;
}): React.JSX.Element {
  const today = useToday();
  const [month, setMonth] = useState(initial);
  const [day, setDay] = useState<IsoDate>('');
  const list = useTeamCalendar(month, focus).data ?? [];
  const start = `${month}-01`;
  const holidays = useHolidays(`${shift(month, -1)}-20`, `${shift(month, 1)}-10`);
  const on = (d: IsoDate): TeamCalendarEntry[] =>
    isOff(d, holidays) ? [] : list.filter((r) => d >= r.from && d <= r.to);
  const statusOf = (r: TeamCalendarEntry): string => statusText(r.status, r.person);
  const items = (d: IsoDate): PhoneCalItem[] => [
    ...(holidays.has(d) ? [{ c: 'dt-hol', t: holidays.get(d) ?? '', s: 'Public holiday' }] : []),
    ...on(d).map((r) => ({
      c: r.id === focus ? 'dt-ev' : r.status === 'APPROVED' ? 'dt-lv' : 'dt-pe',
      t: r.person.fullName,
      person: r.person,
      s: `${r.id === focus ? 'This request' : statusOf(r)}, ${leaveTypeName(r.type)} leave`,
      href: `/team/${r.id}`,
    })),
  ];
  const nav = (n: number, label: string) => (
    <button
      type="button"
      className="iconbtn sm"
      aria-label={label}
      onClick={() => {
        setMonth(shift(month, n));
      }}
    >
      <Icon name={n < 0 ? 'chevleft' : 'chevright'} />
    </button>
  );

  return (
    <section className="card lcal">
      <header>
        <h2>{title}</h2>
        <div className="right">
          {nav(-1, 'Previous month')}
          <b className="lmonth" aria-live="polite">
            {fmt(start, { month: 'long', year: 'numeric' })}
          </b>
          {nav(1, 'Next month')}
        </div>
      </header>
      <div className="lkey">
        <Keys
          items={[
            ...(focus ? [['k-me', 'This request'] as const] : []),
            ['k-ok', 'Approved'],
            ['k-pe', 'Pending'],
            ['k-hol', 'Public holiday'],
            ['k-off', 'Weekend'],
          ]}
        />
      </div>
      <PhoneCalendar
        month={month}
        today={today}
        selected={day}
        onSelect={setDay}
        items={items}
        holidays={holidays}
      />
      <div className="calscroll">
        <MonthGrid
          month={month}
          today={today}
          weekdays="short"
          dayClass={(d) =>
            cn(
              isWeekend(d) && 'off',
              holidays.has(d) && 'hol',
              focus && on(d).some((r) => r.id === focus) && 'req',
            )
          }
          renderDay={(d) => {
            const here = on(d);
            return (
              <>
                {holidays.has(d) ? <span className="ev holiday">{holidays.get(d)}</span> : null}
                {here.slice(0, 3).map((r) => (
                  <Link
                    key={r.id}
                    className={cn(
                      'lc',
                      r.status === 'APPROVED' ? 'ok' : r.status === 'REJECTED' ? 'no' : 'pe',
                      r.id === focus && 'me',
                    )}
                    to={`/team/${r.id}`}
                    {...tip(
                      range(r),
                      `${r.person.fullName}, ${leaveTypeName(r.type)}, ${statusOf(r)}`,
                    )}
                  >
                    <Avatar person={r.person} />
                    <span>
                      {firstName(r.person.fullName)}
                      {r.half ? `, ${r.half}` : ''}
                    </span>
                  </Link>
                ))}
                {here.length > 3 ? <em className="lmore">{here.length - 3} more</em> : null}
              </>
            );
          }}
        />
      </div>
    </section>
  );
}
