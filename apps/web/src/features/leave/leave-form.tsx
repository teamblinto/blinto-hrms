import { zodResolver } from '@hookform/resolvers/zod';
import { leaveTypeName, reqDays } from '@repo/domain';
import {
  type FileRef,
  type Half,
  LEAVE_TYPES,
  type LeaveDraft,
  type LeavePreview,
  type LeaveType,
  type Urgency,
} from '@repo/types';
import { useEffect, useMemo } from 'react';
import { Controller, useForm, type UseFormSetError, useWatch } from 'react-hook-form';
import { Link, useNavigate } from 'react-router-dom';
import { z } from 'zod';

import { useDialog } from '@/app/dialog-url';
import { Button } from '@/design/button';
import { Call } from '@/design/call';
import { Card } from '@/design/card';
import { Chip } from '@/design/chip';
import { DatePicker } from '@/design/date-picker';
import { Field, Input, Textarea } from '@/design/field';
import { FileField } from '@/design/file-field';
import { MESSAGES } from '@/design/messages';
import { Radio } from '@/design/radio';
import { Segmented } from '@/design/segmented';
import { Select } from '@/design/select';
import { useToast } from '@/design/toast-context';
import { ApiError, errorText } from '@/lib/api-client';
import { useToday } from '@/lib/clock';
import { useHolidays } from '@/lib/holidays';
import { cn } from '@/lib/cn';

import { useDiscardDraft, useLeavePreview, useSaveDraft } from './api';
import { leaveFormStore, type LeaveFormSnapshot } from './form-store';

/** Only casual leave can be a half day (leave.js:2-4). */
export const HALF_LABEL = 'Half day (casual)';
const TYPE_OPTIONS = LEAVE_TYPES.flatMap((t) =>
  t === 'CASUAL' ? [leaveTypeName(t), HALF_LABEL] : [leaveTypeName(t)],
);
const typeOfLabel = (label: string): LeaveType | null =>
  label === HALF_LABEL ? 'CASUAL' : (LEAVE_TYPES.find((t) => leaveTypeName(t) === label) ?? null);

interface Values {
  typeLabel: string;
  urgency: Urgency;
  half: '' | Half;
  from: string;
  to: string;
  reason: string;
  handover: string;
  attachment: FileRef | null;
  certificate: FileRef | null;
}

/** The form values as the API's draft/submit body (`draft(f)`, app.js:127-131). */
function toSnapshot(v: Values, trial: boolean): LeaveFormSnapshot {
  const type = trial ? 'CASUAL' : typeOfLabel(v.typeLabel);
  const half: Half | null = trial
    ? v.half || null
    : v.typeLabel === HALF_LABEL
      ? v.half || 'AM'
      : null;

  return {
    type,
    half,
    from: v.from || null,
    to: (half ? v.from : v.to) || null,
    urgency: v.urgency,
    reason: v.reason.trim(),
    handover: v.handover.trim(),
    attachmentFileId: v.attachment?.id ?? null,
    certificateFileId: v.certificate?.id ?? null,
    attachment: v.attachment,
    certificate: v.certificate,
  };
}

function toValues(s: LeaveFormSnapshot | LeaveDraft | null, trial: boolean): Values {
  return {
    typeLabel: trial
      ? 'Casual'
      : s?.type === 'CASUAL' && s.half
        ? HALF_LABEL
        : s?.type
          ? leaveTypeName(s.type)
          : '',
    urgency: s?.urgency ?? (trial ? 'EMERGENCY' : 'REGULAR'),
    half: s?.half ?? (trial ? '' : 'AM'),
    from: s?.from ?? '',
    to: s?.to ?? '',
    reason: s?.reason ?? '',
    handover: s?.handover ?? '',
    attachment: s?.attachment ?? null,
    certificate: s?.certificate ?? null,
  };
}

const cellLabel = (n: number, one: string, many: string): string =>
  n === 1 || n === 0.5 ? one : many;

/** `leaveCheck(d)` (leave.js:32-47): the day-count strip, holidays note and calls. */
export function LeaveChecks({ preview }: { preview: LeavePreview }): React.JSX.Element {
  const s = preview.strip;

  return (
    <>
      {s ? (
        <div className="lcount">
          <div>
            <b>{s.daysSelected}</b>
            <span>{s.daysSelected === 1 ? 'Day selected' : 'Days selected'}</span>
          </div>
          <div>
            <b>{s.weekendDays}</b>
            <span>{s.weekendDays === 1 ? 'Weekend day' : 'Weekend days'}</span>
          </div>
          <div>
            <b>{s.publicHolidays}</b>
            <span>{s.publicHolidays === 1 ? 'Public holiday' : 'Public holidays'}</span>
          </div>
          <div className="main">
            <b>{s.leaveDays}</b>
            <span>{cellLabel(s.leaveDays, 'Leave day', 'Leave days')}</span>
          </div>
          {s.daysWithoutPay ? (
            <div className="warnc">
              <b>{s.daysWithoutPay}</b>
              <span>{cellLabel(s.daysWithoutPay, 'Day without pay', 'Days without pay')}</span>
            </div>
          ) : null}
          {s.leftAfter === null ? null : (
            <div className={s.overBalance ? 'neg' : ''}>
              <b>{s.leftAfter}</b>
              <span>{s.leftAfterLabel}</span>
            </div>
          )}
        </div>
      ) : null}
      {preview.holidaysNote ? <p className="small">{preview.holidaysNote}</p> : null}
      {preview.calls.map((c) => (
        <Call key={c.text} kind={c.kind}>
          {c.text}
        </Call>
      ))}
    </>
  );
}

/** Maps API field errors onto the form (type/from/to/reason). */
function applyApiErrors(cause: unknown, setError: UseFormSetError<Values>): string | null {
  if (!(cause instanceof ApiError)) return String(cause);
  const map: Record<string, keyof Values> = {
    type: 'typeLabel',
    from: 'from',
    to: 'to',
    reason: 'reason',
  };
  let shown = false;
  for (const [field, name] of Object.entries(map)) {
    const message = cause.fieldError(field);
    if (message) {
      setError(name, { message }, { shouldFocus: !shown });
      shown = true;
    }
  }
  return shown ? null : cause.message;
}

/** "Request new leave" (leave.js:50-62). */
export function LeaveForm({
  trial,
  draft,
}: {
  trial: boolean;
  draft: LeaveDraft | null;
}): React.JSX.Element {
  const toast = useToast();
  const navigate = useNavigate();
  const { href } = useDialog();
  const saveDraft = useSaveDraft();
  const discard = useDiscardDraft();
  const schema = useMemo(
    () =>
      z
        .object({
          typeLabel: z.string(),
          urgency: z.enum(['REGULAR', 'EMERGENCY', 'SICKNESS']),
          half: z.enum(['', 'AM', 'PM']),
          from: z.string().min(1, MESSAGES.required),
          to: z.string(),
          reason: z.string().trim().min(1, MESSAGES.required),
          handover: z.string(),
          attachment: z.custom<FileRef | null>(),
          certificate: z.custom<FileRef | null>(),
        })
        .superRefine((v, ctx) => {
          if (!trial && !v.typeLabel)
            ctx.addIssue({ code: 'custom', path: ['typeLabel'], message: MESSAGES.required });
          const half = trial ? !!v.half : v.typeLabel === HALF_LABEL;
          if (!half && !v.to)
            ctx.addIssue({ code: 'custom', path: ['to'], message: MESSAGES.required });
        }),
    [trial],
  );
  const {
    control,
    register,
    handleSubmit,
    getValues,
    subscribe,
    setValue,
    setError,
    clearErrors,
    formState: { errors },
  } = useForm<Values>({
    resolver: zodResolver(schema),
    reValidateMode: 'onSubmit',
    defaultValues: toValues(leaveFormStore.get() ?? draft, trial),
  });
  const v = useWatch({ control }) as Values;
  const snap = toSnapshot(v, trial);
  const isHalf = !!snap.half;
  const today = useToday();
  const holidays = useHolidays(snap.from ?? today, snap.to ?? snap.from ?? today);
  const preview = useLeavePreview(
    { type: snap.type, half: snap.half, from: snap.from, to: snap.to, urgency: snap.urgency },
    !!(snap.from ?? snap.to),
  );
  const p = snap.from || snap.to ? preview.data : undefined;

  useEffect(() => {
    leaveFormStore.set(toSnapshot(getValues(), trial));
    return subscribe({
      formState: { values: true },
      callback: ({ values }) => {
        leaveFormStore.set(toSnapshot(values, trial));
      },
    });
  }, [getValues, subscribe, trial]);

  const field = (name: 'reason' | 'handover') =>
    register(name, {
      onChange: () => {
        clearErrors(name);
      },
    });

  const onSubmit = handleSubmit((values) => {
    const d = toSnapshot(values, trial);
    const from = d.from ?? '';
    const to = d.to ?? from;
    if (from > to) {
      setError(
        'to',
        { message: 'End date must be on or after the start date.' },
        { shouldFocus: true },
      );
      return;
    }
    if (d.type !== 'MATERNITY' && !reqDays({ from, to, half: d.half }, holidays)) {
      setError(
        'from',
        { message: 'These dates are all weekends or public holidays.' },
        { shouldFocus: true },
      );
      return;
    }
    leaveFormStore.set(d);
    void navigate(href('summary'));
  });

  const onSaveDraft = async () => {
    try {
      await saveDraft.mutateAsync(toSnapshot(getValues(), trial));
      toast('Draft saved');
    } catch (cause) {
      const message = applyApiErrors(cause, setError);
      if (message) toast(message);
    }
  };

  const onDiscard = async () => {
    try {
      await discard.mutateAsync();
    } catch (cause) {
      toast(errorText(cause));
      return;
    }
    toast('Draft discarded');
    leaveFormStore.clear();
  };

  const radio = (value: Urgency, label: string) => (
    <Radio value={value} {...register('urgency')}>
      {label}
    </Radio>
  );

  return (
    <Card
      title="Request new leave"
      className="lform"
      right={
        <>
          {draft ? (
            <>
              <Chip kind="info">Draft saved</Chip>
              <button type="button" className="link" onClick={() => void onDiscard()}>
                Discard
              </button>
            </>
          ) : null}
          <Link className="link donly" to={href('policy')}>
            Leave policy
          </Link>
        </>
      }
    >
      <form
        className={cn('body form', p?.hasDatesWarning && 'datewarn')}
        noValidate
        onSubmit={(e) => void onSubmit(e)}
      >
        {trial ? (
          <Field label="Leave type">
            <Input value="Casual" readOnly />
          </Field>
        ) : (
          <Field label="Leave type" error={errors.typeLabel?.message}>
            <Controller
              control={control}
              name="typeLabel"
              render={({ field: f }) => (
                <Select
                  options={TYPE_OPTIONS}
                  placeholder="Select leave type"
                  required
                  value={f.value}
                  onChange={(x) => {
                    f.onChange(x);
                    clearErrors('typeLabel');
                    if (x === HALF_LABEL) setValue('to', getValues('from'));
                  }}
                  onBlur={f.onBlur}
                />
              )}
            />
          </Field>
        )}
        <fieldset className="field">
          <legend>{trial ? 'Why you need leave' : 'Urgency'}</legend>
          <div className="radios">
            {trial ? (
              <>
                {radio('EMERGENCY', 'Emergency')}
                {radio('SICKNESS', 'Sickness')}
              </>
            ) : (
              <>
                {radio('REGULAR', 'Regular')}
                {radio('EMERGENCY', 'Emergency')}
              </>
            )}
          </div>
        </fieldset>
        <div className="field full" hidden={!trial && v.typeLabel !== HALF_LABEL}>
          <span className="lab">{trial ? 'Day length' : 'Which half'}</span>
          <Segmented<'' | Half>
            label={trial ? 'Day length' : 'Which half'}
            options={
              trial
                ? [
                    { value: '', label: 'Full day' },
                    { value: 'AM', label: 'First half' },
                    { value: 'PM', label: 'Second half' },
                  ]
                : [
                    { value: 'AM', label: 'First half' },
                    { value: 'PM', label: 'Second half' },
                  ]
            }
            value={trial ? v.half : v.half || 'AM'}
            onChange={(x) => {
              setValue('half', x);
              if (x) setValue('to', getValues('from'));
            }}
          />
        </div>
        <Field label="Start date" error={errors.from?.message}>
          <Controller
            control={control}
            name="from"
            render={({ field: f }) => (
              <DatePicker
                value={f.value}
                required
                rangeFrom={snap.from ?? undefined}
                rangeTo={snap.to ?? undefined}
                onChange={(x) => {
                  f.onChange(x);
                  clearErrors(['from', 'to']);
                  const to = getValues('to');
                  if (isHalf || !to || to < x) setValue('to', x);
                }}
                onBlur={f.onBlur}
              />
            )}
          />
        </Field>
        <Field label="End date" error={errors.to?.message}>
          <Controller
            control={control}
            name="to"
            render={({ field: f }) => (
              <DatePicker
                value={isHalf ? v.from : f.value}
                required
                disabled={isHalf}
                min={snap.from ?? undefined}
                rangeFrom={snap.from ?? undefined}
                rangeTo={snap.to ?? undefined}
                onChange={(x) => {
                  f.onChange(x);
                  clearErrors('to');
                }}
                onBlur={f.onBlur}
              />
            )}
          />
        </Field>
        <div className="full calls" aria-live="polite">
          {p ? <LeaveChecks preview={p} /> : null}
        </div>
        <Field label="Reason / description" full error={errors.reason?.message}>
          <Textarea
            required
            maxLength={200}
            placeholder="Briefly explain the purpose of your leave"
            {...field('reason')}
          />
        </Field>
        <Field label="Handover" optional full>
          <Textarea
            placeholder="Active work, backup person, deadlines and links"
            {...field('handover')}
          />
        </Field>
        <div className="full">
          <FileField
            label="Attachment"
            purpose="LEAVE_ATTACHMENT"
            optional
            accept="image/*,.pdf"
            value={v.attachment}
            onChange={(f) => {
              setValue('attachment', f);
            }}
          />
        </div>
        <div className="full" hidden={!p?.needsCertificate}>
          <FileField
            label="Medical certificate"
            purpose="MEDICAL_CERTIFICATE"
            optional
            help="Only authorized HR staff can open it."
            value={v.certificate}
            onChange={(f) => {
              setValue('certificate', f);
            }}
          />
        </div>
        <div className="full lbtns">
          <Button onClick={() => void onSaveDraft()} disabled={saveDraft.isPending}>
            Save as draft
          </Button>
          <Button cls="pri" type="submit">
            Submit request
          </Button>
        </div>
      </form>
    </Card>
  );
}
