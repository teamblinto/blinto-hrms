import { type FormEvent, useState } from 'react';

import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Input, Select, Textarea } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';
import { EVENT_TYPE_OPTIONS } from '@/data/fixtures';
import type { CalendarEvent, CalendarEventKind } from '@/data/types';

export interface CreateEventDialogProps {
  open: boolean;
  onClose: () => void;
  onSave: (event: CalendarEvent) => void;
  /** Pre-selects the day the user clicked in the grid. */
  defaultDate?: string;
}

export function CreateEventDialog({
  defaultDate = '',
  onClose,
  onSave,
  open,
}: CreateEventDialogProps): React.JSX.Element {
  const [title, setTitle] = useState('');
  const [kind, setKind] = useState<CalendarEventKind>('annual-leave');
  const [startDate, setStartDate] = useState(defaultDate);
  const [endDate, setEndDate] = useState('');
  const [description, setDescription] = useState('');

  function handleSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();

    onSave({
      date: startDate,
      description,
      endDate: endDate || undefined,
      id: `ce-${Date.now()}`,
      kind,
      title,
    });

    setTitle('');
    setDescription('');
    setEndDate('');
    onClose();
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Create New Event"
      size="sm"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="create-event-form">
            Save Event
          </Button>
        </>
      }
    >
      <form id="create-event-form" onSubmit={handleSubmit} className="flex flex-col gap-5">
        <Field label="Event Title">
          {(props) => (
            <Input
              {...props}
              required
              placeholder="e.g., Q4 Planning Session"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              className="bg-surface-subtle"
            />
          )}
        </Field>

        <Field label="Event Type">
          {(props) => (
            <Select
              {...props}
              options={EVENT_TYPE_OPTIONS}
              value={kind}
              onChange={(event) => setKind(event.target.value as CalendarEventKind)}
              className="bg-surface-subtle"
            />
          )}
        </Field>

        <div className="grid gap-5 sm:grid-cols-2">
          <Field label="Start Date">
            {(props) => (
              <Input
                {...props}
                type="date"
                required
                value={startDate}
                onChange={(event) => setStartDate(event.target.value)}
                className="bg-surface-subtle"
              />
            )}
          </Field>
          <Field label="End Date">
            {(props) => (
              <Input
                {...props}
                type="date"
                min={startDate || undefined}
                value={endDate}
                onChange={(event) => setEndDate(event.target.value)}
                className="bg-surface-subtle"
              />
            )}
          </Field>
        </div>

        <Field label="Description">
          {(props) => (
            <Textarea
              {...props}
              rows={3}
              placeholder="Add event details..."
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              className="bg-surface-subtle"
            />
          )}
        </Field>
      </form>
    </Modal>
  );
}
