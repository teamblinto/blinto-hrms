import { MONTHS, RESULT_CHIP, RESULT_LABEL } from '@repo/domain';
import type { AttendanceDay, AttendanceMonth, PersonRef } from '@repo/types';
import type { ReactNode } from 'react';

import { Chip } from '@/design/chip';
import { Select } from '@/design/select';
import { Who } from '@/design/who';

import { monthKey } from './format';

/** `dayChipFor` (attendance.js:21-22): the result chip; plain "Late" past the allowance. */
export function DayResultChip({ day }: { day: Pick<AttendanceDay, 'result'> }): React.JSX.Element {
  return <Chip kind={RESULT_CHIP[day.result] || 'neutral'}>{RESULT_LABEL[day.result]}</Chip>;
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
