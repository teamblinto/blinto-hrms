import { RESULT_LABEL, wd } from '@repo/domain';
import type { FileRef } from '@repo/types';
import { useState } from 'react';

import type { DialogRouteProps } from '@/app/dialog-url';
import { Button } from '@/design/button';
import { Icon } from '@/design/icons';
import { Dialog } from '@/design/dialog';
import { Field, Textarea } from '@/design/field';
import { FileField } from '@/design/file-field';
import { MESSAGES } from '@/design/messages';
import { useToast } from '@/design/toast-context';
import { ApiError, errorText } from '@/lib/api-client';

import { useAttendanceMonth, useMarkException } from './api';
import { inText } from './format';

/** "Mark as exception?" for HR, Admin, Owner (attendance.js:142-146). */
export default function AttendanceExceptionDialog({
  params,
  onClose,
}: DialogRouteProps): React.JSX.Element | null {
  const [userId = '', date = ''] = (params.get('id') ?? '').split('|');
  const { data: month } = useAttendanceMonth(userId, date.slice(0, 7), date.length === 10);
  const day = month?.days.find((d) => d.date === date);
  const mark = useMarkException();
  const toast = useToast();
  const [reason, setReason] = useState('');
  const [evidence, setEvidence] = useState<FileRef | null>(null);
  const [error, setError] = useState('');

  if (!month || !day?.canMarkException) return null;
  // The record's own label (`a.label`, attendance.js:145), before the month's count turns it into "Late".
  const label = RESULT_LABEL[day.result === 'LATE' ? 'LATE_ALLOWANCE' : day.result];

  const submit = async () => {
    if (!reason.trim()) return setError(MESSAGES.required);
    try {
      await mark.mutateAsync({
        userId,
        date,
        reason: reason.trim(),
        evidenceFileId: evidence?.id ?? null,
      });
      toast('Marked as exception');
      onClose();
    } catch (err) {
      const field = err instanceof ApiError ? err.fieldError('reason') : undefined;
      if (field) setError(field);
      else {
        toast(errorText(err));
        onClose();
      }
    }
  };

  return (
    <Dialog
      title="Mark as exception?"
      sub="The day will count as on time."
      onClose={onClose}
      onSubmit={() => {
        void submit();
      }}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button cls="pri" type="submit" disabled={mark.isPending}>
            Mark as exception
          </Button>
        </>
      }
    >
      <div className="stack" style={{ gap: 16 }}>
        <p>
          {month.person.fullName}, {wd(date)}.
        </p>
        <div className="call warn">
          <Icon name="info" size={16} />
          <span>
            {`Recorded: ${
              day.clockIn === null
                ? label
                : `${inText(day)} to ${day.clockOut === null ? 'now' : inText({ clockIn: day.clockOut })}, ${label}`
            }.`}
          </span>
        </div>
        <FileField
          label="Evidence"
          purpose="ATTENDANCE_EXCEPTION_EVIDENCE"
          subjectUserId={userId}
          optional
          accept="image/*,.pdf"
          value={evidence}
          onChange={setEvidence}
        />
        <Field label="Reason" error={error}>
          <Textarea
            name="reason"
            required
            maxLength={500}
            placeholder="What happened and what you checked. Admin will see this, the employee will not."
            value={reason}
            onChange={(e) => {
              setReason(e.currentTarget.value);
              setError('');
            }}
          />
        </Field>
        <p className="small">
          Exceptions are for a verified HRMS fault, approved leave, off-site work, or a real
          emergency.
        </p>
      </div>
    </Dialog>
  );
}
