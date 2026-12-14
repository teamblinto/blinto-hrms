import { canManageHolidays, fmt } from '@repo/domain';
import type { IsoDate } from '@repo/types';
import { useState } from 'react';

import type { DialogRouteProps } from '@/app/dialog-url';
import { Button } from '@/design/button';
import { DatePicker } from '@/design/date-picker';
import { Dialog } from '@/design/dialog';
import { Field, Input, Textarea } from '@/design/field';
import { Icon } from '@/design/icons';
import { useToast } from '@/design/toast-context';
import { useActor } from '@/features/auth';
import { errorText } from '@/lib/api-client';
import { useToday } from '@/lib/clock';
import { useHolidays } from '@/lib/holidays';

import { useAddHolidays, useRemoveHoliday, useUpdateHoliday } from './api';
import { parseHolidayLines } from './holiday-lines';

const plural = (n: number): string => `${String(n)} ${n === 1 ? 'holiday' : 'holidays'}`;

/** "Public holidays" (screens.js:141-150, app.js:184-204). HR keeps the list, a year at a time. */
export default function HolidaysDialog({ onClose }: DialogRouteProps): React.JSX.Element | null {
  const allowed = canManageHolidays(useActor());
  const today = useToday();
  const toast = useToast();
  const [year, setYear] = useState(Number(today.slice(0, 4)));
  const [name, setName] = useState('');
  const [date, setDate] = useState('');
  const [bulk, setBulk] = useState('');
  const [editing, setEditing] = useState<IsoDate | null>(null);
  const [errors, setErrors] = useState<Partial<Record<'name' | 'date' | 'bulk', string>>>({});
  const holidays = useHolidays(`${String(year)}-01-01`, `${String(year)}-12-31`);
  const add = useAddHolidays();
  const update = useUpdateHoliday();
  const remove = useRemoveHoliday();
  if (!allowed) return null;

  const list = [...holidays].sort((a, b) => a[0].localeCompare(b[0]));
  const busy = add.isPending || update.isPending;
  const reset = (): void => {
    setName('');
    setDate('');
    setBulk('');
    setEditing(null);
    setErrors({});
  };

  const submit = async (): Promise<void> => {
    const text = bulk.trim();
    if (text && !editing) {
      const { lines, bad } = parseHolidayLines(text);
      if (bad.length)
        return setErrors({
          bulk: `Check line${bad.length > 1 ? 's' : ''} ${bad.join(', ')}. Use a date, then the name, like 2027-12-16, Victory Day.`,
        });
      const r = await add.mutateAsync(lines);
      toast(`${plural(r.added)} added${r.existing ? `, ${String(r.existing)} already there` : ''}`);
      setYear(Number([...lines].sort((a, b) => a.date.localeCompare(b.date))[0]!.date.slice(0, 4)));
      return reset();
    }
    if (!name.trim())
      return setErrors({ name: 'Enter the holiday name, or add many at once below.' });
    if (!date) return setErrors({ date: 'Choose the date.' });
    if (editing) {
      await update.mutateAsync({ date: editing, next: { date, name: name.trim() } });
      toast('Holiday updated');
    } else {
      const r = await add.mutateAsync([{ date, name: name.trim() }]);
      if (r.existing) return setErrors({ date: 'There is already a holiday on this date.' });
      toast('Holiday added');
    }
    setYear(Number(date.slice(0, 4)));
    reset();
  };

  const yearButton = (d: -1 | 1) => (
    <button
      type="button"
      className="iconbtn sm"
      aria-label={d > 0 ? 'Next year' : 'Previous year'}
      onClick={() => {
        setYear(year + d);
      }}
    >
      <Icon name={d > 0 ? 'chevright' : 'chevleft'} />
    </button>
  );

  return (
    <Dialog
      title="Public holidays"
      sub="Leave day counts skip these dates."
      onClose={onClose}
      onSubmit={() => {
        submit().catch((cause: unknown) => {
          toast(errorText(cause));
        });
      }}
      footer={
        <>
          {editing ? (
            <Button onClick={reset}>Cancel edit</Button>
          ) : (
            <Button onClick={onClose}>Close</Button>
          )}
          <Button cls="pri" type="submit" disabled={busy}>
            {editing ? 'Save holiday' : 'Add holidays'}
          </Button>
        </>
      }
    >
      <div className="stack" style={{ gap: 16 }}>
        <div className="hyear">
          {yearButton(-1)}
          <b>{year}</b>
          {yearButton(1)}
          <span className="small">{plural(list.length)}</span>
        </div>
        <ul className="hlist">
          {list.length ? (
            list.map(([d, n]) => (
              <li key={d}>
                <span>
                  <b>{n}</b>
                  <small>
                    {fmt(d, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })}
                  </small>
                </span>
                <button
                  type="button"
                  className="iconbtn sm"
                  aria-label={`Edit ${n}`}
                  onClick={() => {
                    setEditing(d);
                    setName(n);
                    setDate(d);
                    setBulk('');
                    setErrors({});
                  }}
                >
                  <Icon name="edit" size={16} />
                </button>
                <button
                  type="button"
                  className="iconbtn sm"
                  aria-label={`Remove ${n}`}
                  disabled={remove.isPending}
                  onClick={() => {
                    remove.mutateAsync(d).then(
                      () => {
                        if (editing === d) reset();
                        toast('Holiday removed');
                      },
                      (cause: unknown) => {
                        toast(errorText(cause));
                      },
                    );
                  }}
                >
                  <Icon name="del" size={16} />
                </button>
              </li>
            ))
          ) : (
            <li className="small">No holidays for {year} yet</li>
          )}
        </ul>
        <div className="form">
          <Field label="Holiday name" error={errors.name}>
            <Input
              placeholder="e.g. Victory Day"
              maxLength={150}
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                setErrors({});
              }}
            />
          </Field>
          <Field label="Date" error={errors.date}>
            <DatePicker
              value={date}
              onChange={(d) => {
                setDate(d);
                setErrors({});
              }}
              name="hdate"
            />
          </Field>
        </div>
        {editing ? null : (
          <details className="hbulk">
            <summary>Add many at once</summary>
            <Field
              label="One holiday per line: date, name"
              error={errors.bulk}
              help="Paste from a spreadsheet. Dates as YYYY-MM-DD or DD/MM/YYYY."
              full
            >
              <Textarea
                placeholder={
                  '2027-02-21, International Mother Language Day\n2027-03-26, Independence Day\n2027-12-16, Victory Day'
                }
                value={bulk}
                onChange={(e) => {
                  setBulk(e.target.value);
                  setErrors({});
                }}
              />
            </Field>
          </details>
        )}
      </div>
    </Dialog>
  );
}
