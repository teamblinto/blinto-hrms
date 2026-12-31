import { zodResolver } from '@hookform/resolvers/zod';
import { eachDay, reqDays } from '@repo/domain';
import type {
  FileRef,
  Half,
  LeaveDraft,
  LeavePreview,
  LeaveTypeOption,
  Urgency,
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

/** A half day of casual or sick leave is its own choice in the list, except on probation. */
const HALF = '/half';
const typeOptions = (types: readonly LeaveTypeOption[], trial: boolean) =>
  types.flatMap((t) => [
    { value: t.type, label: t.name },
    ...(t.half && !trial
      ? [{ value: t.type + HALF, label: `Half day (${t.name.toLowerCase()})` }]
      : []),
  ]);

interface Values {
  kind: string; // a leave type, or `TYPE/half`
  urgency: Urgency;
  half: '' | Half;
  from: string;
  to: string;
  reason: string;
  handover: string;
  attachment: FileRef | null;
}

/** The form values as the API's draft/submit body (`draft(f)`, app.js:127-131). */
function toSnapshot(v: Values, trial: boolean): LeaveFormSnapshot {
  const type = v.kind.replace(HALF, '') || null;
  const half: Half | null = trial
    ? (type === 'CASUAL' && v.half) || null
    : v.kind.endsWith(HALF)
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
    attachment: v.attachment,
  };
}

function toValues(
  s: LeaveFormSnapshot | LeaveDraft | null,
  trial: boolean,
  types: readonly LeaveTypeOption[],
): Values {
  // A draft may name a category that HR turned off since.
  const type = types.find((t) => t.type === s?.type)?.type ?? '';

  return {
    kind:
      types.length === 1 ? (types[0]?.type ?? '') : type && s?.half && !trial ? type + HALF : type,
    urgency: s?.urgency ?? (trial ? 'EMERGENCY' : 'REGULAR'),
    half: s?.half ?? (trial ? '' : 'AM'),
    from: s?.from ?? '',
    to: s?.to ?? '',
    reason: s?.reason ?? '',
    handover: s?.handover ?? '',
    attachment: s?.attachment ?? null,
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
          {s.weekendDays === null ? null : (
            <div>
              <b>{s.weekendDays}</b>
              <span>{s.weekendDays === 1 ? 'Weekend day' : 'Weekend days'}</span>
            </div>
          )}
          {s.publicHolidays === null ? null : (
            <div>
              <b>{s.publicHolidays}</b>
              <span>{s.publicHolidays === 1 ? 'Public holiday' : 'Public holidays'}</span>
            </div>
          )}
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
            <div>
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

/** Maps API field errors onto the form. */
function applyApiErrors(cause: unknown, setError: UseFormSetError<Values>): string | null {
  if (!(cause instanceof ApiError)) return String(cause);
  const map: Record<string, keyof Values> = {
    type: 'kind',
    from: 'from',
    to: 'to',
    reason: 'reason',
    handover: 'handover',
    attachment: 'attachment',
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

/** "Request new leave" (`leaveForm`, leave.js). */
export function LeaveForm({
  trial,
  types,
  draft,
}: {
  trial: boolean;
  /** What this person can apply for. */
  types: readonly LeaveTypeOption[];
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
          kind: z.string().min(1, MESSAGES.required),
          urgency: z.enum(['REGULAR', 'EMERGENCY', 'SICKNESS']),
          half: z.enum(['', 'AM', 'PM']),
          from: z.string().min(1, MESSAGES.required),
          to: z.string(),
          reason: z.string().trim().min(1, MESSAGES.required),
          handover: z.string().trim().min(1, MESSAGES.required),
          attachment: z.custom<FileRef | null>(),
        })
        .superRefine((v, ctx) => {
          if (!toSnapshot(v, trial).half && !v.to)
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
    defaultValues: toValues(leaveFormStore.get() ?? draft, trial, types),
  });
  const v = useWatch({ control }) as Values;
  const snap = toSnapshot(v, trial);
  const isHalf = !!snap.half;
  const today = useToday();
  const holidays = useHolidays(snap.from ?? today, snap.to ?? snap.from ?? today);
  const preview = useLeavePreview(
    {
      type: snap.type,
      half: snap.half,
      from: snap.from,
      to: snap.to,
      urgency: snap.urgency,
      hasAttachment: !!snap.attachment,
    },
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
    const everyDay = types.find((t) => t.type === d.type)?.everyDay;
    if (!(everyDay ? eachDay(from, to).length : reqDays({ from, to, half: d.half }, holidays))) {
      setError(
        'from',
        { message: 'These dates are all weekends or public holidays.' },
        { shouldFocus: true },
      );
      return;
    }
    // Longer sick leave needs the medical certificate.
    if (p?.needsCertificate && !d.attachment) {
      setError('attachment', { message: 'Add your medical certificate.' });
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
        {types.length === 1 ? (
          <Field label="Leave type">
            <Input value={types[0]?.name} readOnly />
          </Field>
        ) : (
          <Field label="Leave type" error={errors.kind?.message}>
            <Controller
              control={control}
              name="kind"
              render={({ field: f }) => (
                <Select
                  options={typeOptions(types, trial)}
                  placeholder="Select leave type"
                  required
                  value={f.value}
                  onChange={(x) => {
                    f.onChange(x);
                    clearErrors('kind');
                    if (x.endsWith(HALF)) setValue('to', getValues('from'));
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
        <div className="field full" hidden={trial ? snap.type !== 'CASUAL' : !isHalf}>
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
        <Field
          label="Handover"
          full
          error={errors.handover?.message}
          help="Your line manager confirms the handover before approving."
        >
          <Textarea
            required
            placeholder="Active work, backup person, deadlines and links"
            {...field('handover')}
          />
        </Field>
        <div className="full">
          <FileField
            label="Attachment"
            purpose="LEAVE_ATTACHMENT"
            optional={!p?.needsCertificate}
            accept="image/*,.pdf"
            error={p?.needsCertificate ? errors.attachment?.message : undefined}
            value={v.attachment}
            onChange={(f) => {
              setValue('attachment', f);
              clearErrors('attachment');
            }}
          />
          {p?.needsCertificate ? (
            <p className="help">
              Add your medical certificate here. Only your line manager and HR can open it.
            </p>
          ) : null}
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
