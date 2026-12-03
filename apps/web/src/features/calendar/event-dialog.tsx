import { zodResolver } from '@hookform/resolvers/zod';
import { canManageEvents } from '@repo/domain';
import type { CalendarEvent, EventType } from '@repo/types';
import { Controller, useForm } from 'react-hook-form';
import { useNavigate } from 'react-router-dom';
import { z } from 'zod';

import type { DialogRouteProps } from '@/app/dialog-url';
import { Button } from '@/design/button';
import { DatePicker } from '@/design/date-picker';
import { Dialog } from '@/design/dialog';
import { Field, Input, Textarea } from '@/design/field';
import { MESSAGES } from '@/design/messages';
import { Select } from '@/design/select';
import { useToast } from '@/design/toast-context';
import { useActor } from '@/features/auth';
import { ApiError } from '@/lib/api-client';

import { useEvent, useSaveEvent } from './api';

/** screens.js:135 option labels → stored type. */
const EVENT_TYPE_OPTIONS: { value: EventType; label: string }[] = [
  { value: 'COMPANY', label: 'Company event' },
  { value: 'TEAM', label: 'Team event' },
  { value: 'WORK_ANNIVERSARY', label: 'Work anniversary' },
  { value: 'TRAINING', label: 'Training' },
];

const schema = z
  .object({
    title: z.string().trim().min(1, MESSAGES.required),
    type: z.enum(['COMPANY', 'TEAM', 'WORK_ANNIVERSARY', 'TRAINING']),
    from: z.string().min(1, MESSAGES.required),
    to: z.string().min(1, MESSAGES.required),
    text: z.string(),
  })
  .refine((v) => !v.from || !v.to || v.to >= v.from, {
    path: ['to'],
    message: 'End date must be on or after the start date.',
  });
type EventForm = z.infer<typeof schema>;

const SERVER_FIELD: Record<string, keyof EventForm> = {
  title: 'title',
  type: 'type',
  startDate: 'from',
  endDate: 'to',
  description: 'text',
};

/** "Create new event" / "Edit event" (screens.js:133-136, app.js:174-178). HR-family only. */
export default function EventDialog({
  params,
  onClose,
}: DialogRouteProps): React.JSX.Element | null {
  const id = params.get('id');
  const allowed = canManageEvents(useActor());
  const { data, isLoading } = useEvent(allowed ? id : null);
  if (!allowed || (id && isLoading)) return null;

  return <EventFormDialog key={data?.id ?? 'new'} event={data ?? null} onClose={onClose} />;
}

function EventFormDialog({
  event,
  onClose,
}: {
  event: CalendarEvent | null;
  onClose: () => void;
}): React.JSX.Element {
  const toast = useToast();
  const navigate = useNavigate();
  const save = useSaveEvent(event?.id ?? null);
  const {
    register,
    control,
    handleSubmit,
    setError,
    clearErrors,
    formState: { errors, isSubmitting },
  } = useForm<EventForm>({
    resolver: zodResolver(schema),
    reValidateMode: 'onSubmit',
    defaultValues: {
      title: event?.title ?? '',
      type: event?.type ?? 'COMPANY',
      from: event?.startDate ?? '',
      to: event?.endDate ?? '',
      text: event?.description ?? '',
    },
  });
  const clear = (name: keyof EventForm) => () => {
    clearErrors(name);
  };

  return (
    <Dialog
      title={event ? 'Edit event' : 'Create new event'}
      onClose={onClose}
      onSubmit={(e) => {
        void handleSubmit(async (v) => {
          try {
            await save.mutateAsync({
              title: v.title.trim(),
              type: v.type,
              startDate: v.from,
              endDate: v.to,
              description: v.text.trim() || null,
            });
            toast('Event saved');
            void navigate(`/calendar?m=${v.from.slice(0, 7)}`);
          } catch (cause) {
            const fields = cause instanceof ApiError ? Object.entries(cause.details ?? {}) : [];
            const known = fields.filter(([k]) => SERVER_FIELD[k]);
            if (!known.length) {
              toast(cause instanceof Error ? cause.message : String(cause));
              return;
            }
            for (const [k, messages] of known) {
              setError(SERVER_FIELD[k]!, { message: messages[0] });
            }
          }
        })(e);
      }}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button cls="pri" type="submit" disabled={isSubmitting}>
            Save event
          </Button>
        </>
      }
    >
      <div className="form">
        <Field label="Event title" error={errors.title?.message} full>
          <Input
            required
            placeholder="e.g. Q4 planning session"
            {...register('title', { onChange: clear('title') })}
          />
        </Field>
        <Field label="Event type" error={errors.type?.message} full>
          <Controller
            control={control}
            name="type"
            render={({ field }) => (
              <Select
                options={EVENT_TYPE_OPTIONS}
                value={field.value}
                onChange={field.onChange}
                onBlur={field.onBlur}
                name={field.name}
              />
            )}
          />
        </Field>
        <Field label="Start date" error={errors.from?.message}>
          <Controller
            control={control}
            name="from"
            render={({ field }) => (
              <DatePicker
                value={field.value}
                onChange={(d) => {
                  clearErrors('from');
                  field.onChange(d);
                }}
                onBlur={field.onBlur}
                name={field.name}
                required
              />
            )}
          />
        </Field>
        <Field label="End date" error={errors.to?.message}>
          <Controller
            control={control}
            name="to"
            render={({ field }) => (
              <DatePicker
                value={field.value}
                onChange={(d) => {
                  clearErrors('to');
                  field.onChange(d);
                }}
                onBlur={field.onBlur}
                name={field.name}
                required
              />
            )}
          />
        </Field>
        <Field label="Description" error={errors.text?.message} optional full>
          <Textarea placeholder="Add event details" {...register('text')} />
        </Field>
      </div>
    </Dialog>
  );
}
