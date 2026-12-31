import { dayLabel, MONTHS, RESULT_CHIP, RESULT_LABEL, resultNotes } from '@repo/domain';
import type { AttendanceDay, AttendanceMonth, LateAction, LateCell, PersonRef } from '@repo/types';
import type { ReactNode } from 'react';

import { useDialog } from '@/app/dialog-url';
import { Button } from '@/design/button';
import { Chip } from '@/design/chip';
import { Icon } from '@/design/icons';
import { Select } from '@/design/select';
import { Who } from '@/design/who';

import { monthKey } from './format';

/** `dayChipFor` (attendance.js): the result, with what a late arrival or half day means under it. */
export function DayResultChip({
  day,
}: {
  day: Pick<AttendanceDay, 'result' | 'half'>;
}): React.JSX.Element {
  return (
    <>
      <Chip kind={RESULT_CHIP[day.result] || 'neutral'}>{RESULT_LABEL[day.result]}</Chip>
      {resultNotes(day).map((note) => (
        <small key={note} className="pnote">
          {note}
        </small>
      ))}
    </>
  );
}

/** `lateAct(p)` (late.js): issue a warning, decide one, or view the record. */
export function LateActionButton({
  person,
  action,
}: {
  person: PersonRef;
  action: LateAction;
}): React.JSX.Element {
  const { href } = useDialog();

  return action === 'WARN' ? (
    <Button
      cls="sm pri"
      href={href('warnnew', { id: person.id })}
      aria-label={`Issue a warning to ${person.fullName}`}
    >
      Issue warning
    </Button>
  ) : (
    <Button
      cls="sm"
      href={`/team-attendance/late/${person.id}`}
      aria-label={`Late record of ${person.fullName}`}
    >
      {action === 'DECIDE' ? 'Decide' : 'View'}
    </Button>
  );
}

/** `lateCells(p)` (late.js): the "Late this month" and Action cells of the daily lists. */
export const lateCells = (r: LateCell & { person: PersonRef }, limit: number): ReactNode[] => [
  <span key="n" className={r.lateThisMonth > limit ? 'over' : ''}>
    {dayLabel(r.lateThisMonth)}
  </span>,
  r.lateAction ? <LateActionButton key="a" person={r.person} action={r.lateAction} /> : 'None',
];

export function SearchEmployees({
  value,
  onChange,
  label = 'Search employees',
}: {
  value: string;
  onChange: (v: string) => void;
  label?: string;
}): React.JSX.Element {
  return (
    <label className="search sm">
      <Icon name="search" size={16} />
      <span className="sr">{label}</span>
      <input
        value={value}
        placeholder="Search employees"
        onChange={(e) => {
          onChange(e.currentTarget.value);
        }}
      />
    </label>
  );
}

/** `who(p)` with the job title as the second line. */
export const PersonCell = ({ person }: { person: PersonRef }): React.JSX.Element => (
  <Who person={person} sub={person.jobTitle ?? ''} />
);

/** `monthPicks` (attendance.js:87-92): Month and Year selects, plus an optional extra pick. */
export function MonthPicks({
  range,
  value,
  onChange,
  extra,
}: {
  range: Pick<AttendanceMonth, 'firstMonth' | 'lastMonth'>;
  /** The shown month, `YYYY-MM`. */
  value: string;
  onChange: (pick: { y: number; m: number }) => void;
  extra?: ReactNode;
}): React.JSX.Element {
  const y = Number(value.slice(0, 4));
  const m = Number(value.slice(5));
  const fy = Number(range.firstMonth.slice(0, 4));
  const ly = Number(range.lastMonth.slice(0, 4));
  const years = Array.from({ length: ly - fy + 1 }, (_, i) => String(ly - i));
  const months = MONTHS.map((name, i) => ({ value: String(i + 1), label: name })).filter((o) => {
    const k = monthKey(y, Number(o.value));
    return k >= range.firstMonth && k <= range.lastMonth;
  });

  return (
    <div className="pair picks">
      {extra}
      <Select
        filter
        label="Month"
        options={months}
        value={String(m)}
        onChange={(v) => {
          onChange({ y, m: Number(v) });
        }}
      />
      <Select
        filter
        label="Year"
        options={years}
        value={String(y)}
        onChange={(v) => {
          onChange({ y: Number(v), m });
        }}
      />
    </div>
  );
}
