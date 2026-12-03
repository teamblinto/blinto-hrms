import {
  clock,
  finalBy,
  parseTime,
  recordedText,
  toMinutes,
  validateCorrectionTimes,
} from '@repo/domain';
import type { FileRef } from '@repo/types';
import { useState } from 'react';

import type { DialogRouteProps } from '@/app/dialog-url';
import { Button } from '@/design/button';
import { Checkbox } from '@/design/checkbox';
import { Dialog } from '@/design/dialog';
import { Field, Textarea } from '@/design/field';
import { FileField } from '@/design/file-field';
import { Icon } from '@/design/icons';
import { MESSAGES } from '@/design/messages';
import { TimePicker } from '@/design/time-picker';
import { useToast } from '@/design/toast-context';
import { useSession } from '@/features/auth';
import { ApiError, errorText } from '@/lib/api-client';
import { useNowMinutes, useToday } from '@/lib/clock';

import { useAttendanceMonth, useCreateCorrection, useTodayStatus } from './api';

type Errors = Partial<Record<'clockIn' | 'clockOut' | 'reason', string>>;

/** "Request a correction" (attendance.js:134-139, 154-165), D2 window. */
export default function CorrectionDialog({
  params,
  onClose,
}: DialogRouteProps): React.JSX.Element | null {
  const date = params.get('id') ?? '';
  const { user } = useSession();
  const today = useToday();
  const now = useNowMinutes();
  const reviewer = finalBy(user);
  const { data: month } = useAttendanceMonth(
    'me',
    date.slice(0, 7),
    /^\d{4}-\d{2}-\d{2}$/.test(date),
  );
  const { data: t } = useTodayStatus();
  const day = month?.days.find((d) => d.date === date);
  const create = useCreateCorrection();
  const toast = useToast();
  const [exc, setExc] = useState(false);
  const [inText, setIn] = useState<string | null>(null);
  const [outText, setOut] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [evidence, setEvidence] = useState<FileRef | null>(null);
  const [errors, setErrors] = useState<Errors>({});

  if (!day?.canRequestCorrection || !t) return null;
  const inValue = inText ?? (day.clockIn === null ? '' : clock(day.clockIn));
  const outValue =
    outText ??
    (day.clockIn !== null && !day.live && day.clockOut !== null ? clock(day.clockOut) : '');
  const outOptional = day.live || date === today;

  const submit = async () => {
    const e: Errors = {};
    if (!reason.trim()) e.reason = MESSAGES.required;
    if (!exc) {
      if (!inValue.trim()) e.clockIn = MESSAGES.required;
      else if (!parseTime(inValue)) e.clockIn = MESSAGES.time;
      if (!outValue.trim() && !outOptional) e.clockOut = MESSAGES.required;
      else if (outValue.trim() && !parseTime(outValue)) e.clockOut = MESSAGES.time;
    }
    if (Object.keys(e).length) return setErrors(e);
    const clockIn = exc ? undefined : toMinutes(parseTime(inValue));
    const clockOut = exc || !outValue.trim() ? null : toMinutes(parseTime(outValue));
    if (!exc) {
      const bad = validateCorrectionTimes({
        date,
        today,
        nowMinutes: now,
        live: day.live,
        clockIn,
        clockOut,
      });
      if (bad) return setErrors({ [bad.field]: bad.message });
    }
    try {
      await create.mutateAsync({
        date,
        kind: exc ? 'EXCEPTION' : 'TIME',
        ...(exc ? {} : { clockIn, clockOut }),
        reason: reason.trim(),
        evidenceFileId: exc ? (evidence?.id ?? null) : null,
      });
      toast(`${exc ? 'Exception request' : 'Correction'} sent to ${reviewer}`);
      onClose();
    } catch (err) {
      if (err instanceof ApiError && err.details) {
        setErrors(Object.fromEntries(Object.entries(err.details).map(([f, m]) => [f, m[0]])));
      } else {
        // The server's own reason; only a 409 (window passed, already requested) ends the dialog.
        toast(errorText(err));
        if (err instanceof ApiError && err.status === 409) onClose();
      }
    }
  };

  return (
    <Dialog
      title="Request a correction"
      sub={`You can send one request. ${reviewer} makes the final decision.`}
      onClose={onClose}
      onSubmit={() => {
        void submit();
      }}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button cls="pri" type="submit" disabled={create.isPending}>
            {`Send to ${reviewer}`}
          </Button>
        </>
      }
    >
      <div className="form">
        <div className="full call info">
          <Icon name="info" size={16} />
          <span>{recordedText(day)}</span>
        </div>
        <Checkbox
          className="full"
          name="fixexc"
          checked={exc}
          onChange={(e) => {
            setExc(e.currentTarget.checked);
          }}
        >
          Request an exception instead of a time change
        </Checkbox>
        <div className="full fixtime" hidden={exc}>
          <Field label="Correct clock in" error={errors.clockIn}>
            <TimePicker
              name="in"
              required
              def={clock(t.officeTime.start)}
              value={inValue}
              onChange={(x) => {
                setIn(x);
                setErrors((e) => ({ ...e, clockIn: undefined }));
              }}
            />
          </Field>
          <Field label="Correct clock out" optional={outOptional} error={errors.clockOut}>
            <TimePicker
              name="out"
              required={!outOptional}
              def={clock(t.officeTime.end)}
              value={outValue}
              onChange={(x) => {
                setOut(x);
                setErrors((e) => ({ ...e, clockOut: undefined }));
              }}
            />
          </Field>
        </div>
        <div className="full" hidden={!exc}>
          <p className="small">
            For a verified HRMS fault, approved leave, off-site work, or a real emergency. If
            approved, the day counts as on time.
          </p>
          <FileField
            label="Evidence"
            purpose="CORRECTION_EVIDENCE"
            optional
            accept="image/*,.pdf"
            value={evidence}
            onChange={setEvidence}
          />
        </div>
        <Field label="Reason" full error={errors.reason}>
          <Textarea
            name="reason"
            required
            maxLength={500}
            placeholder={`What happened, and how ${reviewer} can confirm it`}
            value={reason}
            onChange={(e) => {
              setReason(e.currentTarget.value);
              setErrors((x) => ({ ...x, reason: undefined }));
            }}
          />
        </Field>
      </div>
    </Dialog>
  );
}
