import { type FormEvent, useState } from 'react';

import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Input, Select, Textarea } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';
import {
  useCreateCompanyEvent,
  useDeclareHoliday,
  useUpdateCompanyEvent,
} from '@/data/queries';
import type { CalendarEvent } from '@/data/types';
import { ApiError } from '@/lib/api-client';

export interface CreateEventDialogProps {
  open: boolean;
  onClose: () => void;
  /** Pre-selects the day the user clicked in the grid. */
  defaultDate?: string;
  /** Supplied when editing an existing company event rather than creating one. */
  event?: CalendarEvent | null;
}

/**
 * What this dialog can create.
 *
 * The Figma dropdown also offered "Annual Leave" and "Sick Leave", but there is no
 * employee field here and leave cannot be recorded without saying whose it is -- and leave
 * has its own request-and-approval flow that maintains balances, which creating a bare
 * calendar row would bypass. So leave is filed from the Leaves screen, and this dialog
 * writes the two kinds that are genuinely organisation-wide declarations.
 */
const EVENT_TYPES = [
  { label: 'Company Event', value: 'company-event' },
  { label: 'Public Holiday', value: 'public-holiday' },
];

type EventType = 'company-event' | 'public-holiday';

export function CreateEventDialog({
  defaultDate = '',
  event = null,
  onClose,
  open,
}: CreateEventDialogProps): React.JSX.Element {
  const createEvent = useCreateCompanyEvent();
  const updateEvent = useUpdateCompanyEvent();
  const declareHoliday = useDeclareHoliday();

  const editing = event !== null;

  // Initialised straight from the props rather than synced by an effect: the caller mounts
  // this dialog fresh each time it opens (see its `key`), so the first render already has
  // the right values and there is no second render to reconcile.
  const [type, setType] = useState<EventType>('company-event');
  const [title, setTitle] = useState(event?.title ?? '');
  const [startDate, setStartDate] = useState(event?.date ?? defaultDate);
  const [endDate, setEndDate] = useState(
    event && event.endDate !== event.date ? event.endDate : '',
  );
  const [description, setDescription] = useState(event?.description ?? '');
  const [error, setError] = useState<string | null>(null);

  const saving = createEvent.isPending || updateEvent.isPending || declareHoliday.isPending;

  async function handleSubmit(submitEvent: FormEvent<HTMLFormElement>): Promise<void> {
    submitEvent.preventDefault();
    setError(null);

    try {
      if (editing && event) {
        await updateEvent.mutateAsync({
          id: event.sourceId,
          body: {
            title,
            startDate,
            endDate: endDate || startDate,
            description,
          },
        });
      } else if (type === 'public-holiday') {
        // A holiday is configuration, not an event: leave day counting and absence
        // detection read the same table, so it is declared rather than drawn.
        await declareHoliday.mutateAsync({ name: title, date: startDate });
      } else {
        await createEvent.mutateAsync({
          title,
          startDate,
          ...(endDate ? { endDate } : {}),
          ...(description ? { description } : {}),
        });
      }

      onClose();
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.message : 'Could not save the event.');
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={editing ? 'Edit Event' : 'Create New Event'}
      size="sm"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="create-event-form" disabled={saving}>
            {saving ? 'Saving…' : 'Save Event'}
          </Button>
        </>
      }
    >
      <form
        id="create-event-form"
        onSubmit={(submitEvent) => void handleSubmit(submitEvent)}
        className="flex flex-col gap-5"
      >
        {error ? (
          <p role="alert" className="rounded-lg bg-danger-50 px-4 py-3 text-base text-danger-700">
            {error}
          </p>
        ) : null}

        <Field label="Event Title">
          {(props) => (
            <Input
              {...props}
              required
              placeholder="e.g., Q4 Planning Session"
              value={title}
              onChange={(changed) => setTitle(changed.target.value)}
              className="bg-surface-subtle"
            />
          )}
        </Field>

        {editing ? null : (
          <Field
            label="Event Type"
            hint="Leave is filed from the Leaves screen, where it counts against a balance."
          >
            {(props) => (
              <Select
                {...props}
                options={EVENT_TYPES}
                value={type}
                onChange={(changed) => setType(changed.target.value as EventType)}
                className="bg-surface-subtle"
              />
            )}
          </Field>
        )}

        <div className="grid gap-5 sm:grid-cols-2">
          <Field label="Start Date">
            {(props) => (
              <Input
                {...props}
                type="date"
                required
                value={startDate}
                onChange={(changed) => setStartDate(changed.target.value)}
                className="bg-surface-subtle"
              />
            )}
          </Field>
          {/* A holiday is a single day, so there is no range to offer. */}
          {type === 'public-holiday' && !editing ? null : (
            <Field label="End Date">
              {(props) => (
                <Input
                  {...props}
                  type="date"
                  min={startDate || undefined}
                  value={endDate}
                  onChange={(changed) => setEndDate(changed.target.value)}
                  className="bg-surface-subtle"
                />
              )}
            </Field>
          )}
        </div>

        {type === 'public-holiday' && !editing ? null : (
          <Field label="Description">
            {(props) => (
              <Textarea
                {...props}
                rows={3}
                placeholder="Add event details..."
                value={description}
                onChange={(changed) => setDescription(changed.target.value)}
                className="bg-surface-subtle"
              />
            )}
          </Field>
        )}
      </form>
    </Modal>
  );
}
