import { useState } from 'react';

import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';
import { useDeclareHoliday, useHolidays, useUpdateHoliday } from '@/data/queries';
import { useToast } from '@/components/ui/toast-context';
import { ApiError } from '@/lib/api-client';
import { cn } from '@/lib/cn';
import { formatMediumDate } from '@/lib/format';

import { SaveError, SettingsPanel } from './settings-shared';

export interface HolidaysSectionProps {
  canEdit: boolean;
}

/**
 * Public holidays for one year at a time.
 *
 * A year selector rather than one long list: holidays are declared per year, and the useful
 * question is always "what does next year look like" rather than "what have we ever
 * observed". Cancelled holidays are shown struck through rather than removed, because a
 * holiday that was announced and then withdrawn is something people will ask about.
 */
export function HolidaysSection({ canEdit }: HolidaysSectionProps): React.JSX.Element {
  const [year, setYear] = useState(() => new Date().getFullYear());
  const holidays = useHolidays(year, true);
  const update = useUpdateHoliday();
  const toast = useToast();
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const items = holidays.data ?? [];
  const activeCount = items.filter((item) => item.isActive).length;

  function setActive(id: string, isActive: boolean): void {
    setError(null);
    update.mutate(
      { id, isActive },
      {
        onSuccess: () => {
          toast.success(isActive ? 'Holiday reinstated' : 'Holiday cancelled', {
            description: 'Leave day counting has been updated to match.',
          });
        },
        onError: (cause) => {
          const message = cause instanceof ApiError ? cause.message : 'Could not save that change.';
          setError(message);
          toast.error('Not saved', { description: message });
        },
      },
    );
  }

  return (
    <SettingsPanel
      title="Public Holidays"
      description="Days the office is closed. A holiday inside a leave range is not charged against anybody's balance, and nobody is marked absent on one."
      readOnlyNote={
        canEdit ? undefined : 'Only HR and administrators can declare or cancel a holiday.'
      }
      action={
        <span className="flex items-center gap-3">
          <label className="flex items-center gap-2 text-sm text-ink-600">
            <span className="sr-only sm:not-sr-only">Year</span>
            <Input
              type="number"
              min={2000}
              max={2100}
              value={String(year)}
              onChange={(event) => setYear(Number(event.target.value) || new Date().getFullYear())}
              className="w-[110px] px-3 py-2 text-sm"
            />
          </label>
          {canEdit ? (
            <Button className="rounded-lg" onClick={() => setAdding(true)}>
              Add holiday
            </Button>
          ) : null}
        </span>
      }
    >
      <SaveError message={error} />

      {holidays.isPending ? (
        <p role="status" className="py-8 text-center text-sm text-ink-400">
          Loading…
        </p>
      ) : items.length === 0 ? (
        <p className="py-8 text-center text-sm text-ink-400">
          {`No holidays declared for ${String(year)}.`}
        </p>
      ) : (
        <>
          <p className="text-sm text-ink-500">
            {`${String(activeCount)} holiday${activeCount === 1 ? '' : 's'} in ${String(year)}.`}
          </p>
          <ul className="flex flex-col divide-y divide-line-200">
            {items.map((holiday) => (
              <li key={holiday.id} className="flex flex-wrap items-center gap-4 py-3">
                <span className="w-[120px] shrink-0 text-sm font-semibold text-ink-600 tabular-nums">
                  {formatMediumDate(holiday.holidayDate)}
                </span>
                <span
                  className={cn(
                    'min-w-0 flex-1 truncate text-sm font-bold',
                    holiday.isActive ? 'text-ink-800' : 'text-ink-400 line-through',
                  )}
                >
                  {holiday.name}
                </span>
                {holiday.isActive ? null : (
                  <span className="rounded-full bg-surface-subtle px-2 py-0.5 text-[11px] font-semibold text-ink-500 ring-1 ring-line-300">
                    Cancelled
                  </span>
                )}
                {canEdit ? (
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={update.isPending}
                    onClick={() => setActive(holiday.id, !holiday.isActive)}
                  >
                    {holiday.isActive ? 'Cancel' : 'Reinstate'}
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
        </>
      )}

      {adding ? <AddHolidayDialog year={year} onClose={() => setAdding(false)} /> : null}
    </SettingsPanel>
  );
}

function AddHolidayDialog({
  onClose,
  year,
}: {
  year: number;
  onClose: () => void;
}): React.JSX.Element {
  const declare = useDeclareHoliday();
  const toast = useToast();
  const [name, setName] = useState('');
  const [date, setDate] = useState(`${String(year)}-01-01`);
  const [error, setError] = useState<string | null>(null);

  const valid = name.trim().length > 0 && date.length === 10;

  function submit(event: React.FormEvent): void {
    event.preventDefault();
    setError(null);

    if (!valid) {
      setError('A name and a date are required.');

      return;
    }

    declare.mutate(
      { date, name: name.trim() },
      {
        onError: (cause) => {
          const message =
            cause instanceof ApiError ? cause.message : 'Could not declare that holiday.';
          setError(message);
          toast.error('Holiday not declared', { description: message });
        },
        onSuccess: () => {
          onClose();
          toast.success(`${name.trim()} declared`, {
            description: 'Everybody has been notified, and leave ranges now skip that day.',
          });
        },
      },
    );
  }

  return (
    <Modal
      open
      onClose={onClose}
      size="sm"
      title="Declare a holiday"
      description="Everybody is notified, because a holiday changes how every leave range is counted."
      footer={
        <span className="flex flex-wrap justify-end gap-3">
          <Button variant="secondary" onClick={onClose} disabled={declare.isPending}>
            Cancel
          </Button>
          <Button type="submit" form="holiday-form" disabled={declare.isPending || !valid}>
            {declare.isPending ? 'Saving…' : 'Declare'}
          </Button>
        </span>
      }
    >
      <form id="holiday-form" onSubmit={submit} className="flex flex-col gap-5">
        <Field label="Name" required>
          {(props) => (
            <Input
              {...props}
              value={name}
              maxLength={150}
              placeholder="Victory Day"
              onChange={(event) => setName(event.target.value)}
            />
          )}
        </Field>
        <Field label="Date" required>
          {(props) => (
            <Input
              {...props}
              type="date"
              value={date}
              onChange={(event) => setDate(event.target.value)}
            />
          )}
        </Field>
        <SaveError message={error} />
      </form>
    </Modal>
  );
}
