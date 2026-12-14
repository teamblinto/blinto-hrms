import { canManage, isOff } from '@repo/domain';
import type { IsoDate } from '@repo/types';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';

import { useDialog } from '@/app/dialog-url';
import { Avatar } from '@/design/avatar';
import { Button } from '@/design/button';
import { monthWeeks } from '@/design/calendar-days';
import { Icon } from '@/design/icons';
import { MonthGrid } from '@/design/month-grid';
import { PageHead } from '@/design/page-head';
import { PhoneCalendar } from '@/design/phone-calendar';
import { useActor } from '@/features/auth';
import { useToday } from '@/lib/clock';
import { useHolidays } from '@/lib/holidays';

import { useCalendarMonth } from './api';
import { useShownMonth } from './use-shown-month';
import {
  companyDay,
  covers,
  eventOn,
  leaveCell,
  monthKinds,
  monthLong,
  shiftMonth,
} from './calendar-items';

/** "Blinto calendar" (screens.js:66-85, mobile.js:18-32). */
export default function CalendarPage(): React.JSX.Element {
  const actor = useActor();
  const manage = canManage(actor);
  const today = useToday();
  const dialog = useDialog();
  const navigate = useNavigate();
  const [month, setMonth] = useShownMonth();
  const [mday, setMday] = useState('');
  const { data } = useCalendarMonth(month);
  const weeks = monthWeeks(month);
  const holidays = useHolidays(weeks[0] ?? `${month}-01`, weeks[weeks.length - 1] ?? `${month}-28`);
  const details = (id: string) => dialog.href('details', { id, m: month });

  const renderDay = (d: IsoDate) => {
    const name = holidays.get(d);
    return (
      <>
        {name ? <span className="ev holiday">{name}</span> : null}
        {(data?.events ?? [])
          .filter((e) => eventOn(e, d))
          .map((e) => (
            <button
              key={e.id}
              type="button"
              className="ev event"
              title={e.title}
              onClick={() => void navigate(details(e.id))}
            >
              {e.title}
            </button>
          ))}
        {isOff(d, holidays)
          ? null
          : (data?.leave ?? [])
              .filter((l) => covers(l, d))
              .map((l) => {
                const { cls, text } = leaveCell(l);
                // Photo instead of the name; the name stays in the tooltip and for screen readers.
                return (
                  <span
                    key={l.id}
                    className={`ev evp ${cls}`}
                    title={`${l.person.fullName}: ${text}`}
                  >
                    <Avatar person={l.person} size="xxs" />
                    <span className="sr">{l.person.fullName}: </span>
                    {text}
                  </span>
                );
              })}
      </>
    );
  };

  return (
    <>
      <PageHead
        title="Blinto calendar"
        sub={`${manage ? 'Manage' : 'See'} schedules, holidays and company events.`}
        right={
          manage ? (
            <>
              <Button icon="event" href={dialog.href('holidays', { m: month })}>
                Holidays
              </Button>
              <Button icon="download" onClick={() => window.print()}>
                Export PDF
              </Button>
              <Button cls="pri" icon="plus" href={dialog.href('event', { m: month })}>
                Create event
              </Button>
            </>
          ) : undefined
        }
      />
      <section className="card">
        <header>
          <button
            type="button"
            className="iconbtn sm"
            aria-label="Previous month"
            onClick={() => {
              setMonth(shiftMonth(month, -1));
            }}
          >
            <Icon name="chevleft" />
          </button>
          <h2 style={{ minWidth: 140, textAlign: 'center' }}>{monthLong(month)}</h2>
          <button
            type="button"
            className="iconbtn sm"
            aria-label="Next month"
            onClick={() => {
              setMonth(shiftMonth(month, 1));
            }}
          >
            <Icon name="chevright" />
          </button>
          <div className="right legend">
            {monthKinds(manage).map(([k, label]) => (
              <button
                key={k}
                type="button"
                className={`ev ${k}`}
                aria-haspopup="dialog"
                onClick={() => void navigate(dialog.href('kind', { id: k, m: month }))}
              >
                {label}
              </button>
            ))}
          </div>
        </header>
        <PhoneCalendar
          month={month}
          today={today}
          selected={mday}
          onSelect={setMday}
          items={(d) => companyDay(data, holidays, d, details)}
          holidays={holidays}
        />
        <div className="calscroll">
          <MonthGrid
            month={month}
            today={today}
            dayClass={(d) => isOff(d, holidays) && 'off'}
            renderDay={renderDay}
          />
        </div>
      </section>
    </>
  );
}
