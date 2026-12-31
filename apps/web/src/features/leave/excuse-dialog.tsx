import { range, typeLabel } from '@repo/domain';
import type { FileRef } from '@repo/types';
import { useState } from 'react';

import type { DialogRouteProps } from '@/app/dialog-url';
import { Button } from '@/design/button';
import { Dialog } from '@/design/dialog';
import { Field, Textarea } from '@/design/field';
import { FileField } from '@/design/file-field';
import { Icon } from '@/design/icons';
import { MESSAGES } from '@/design/messages';
import { useToast } from '@/design/toast-context';
import { ApiError } from '@/lib/api-client';

import { useExcuse, useLeaveRequest } from './api';

/** Mark as exception (leave.js:132-135). */
export default function ExcuseDialog({
  params,
  onClose,
}: DialogRouteProps): React.JSX.Element | null {
  const id = params.get('id') ?? '';
  const r = useLeaveRequest(id).data;
  const excuse = useExcuse();
  const toast = useToast();
  const [reason, setReason] = useState('');
  const [evidence, setEvidence] = useState<FileRef | null>(null);
  const [error, setError] = useState('');
  if (!r?.policy.canExcuse) return null;

  const onSubmit = async () => {
    if (!reason.trim()) {
      setError(MESSAGES.required);
      return;
    }
    try {
      await excuse.mutateAsync({
        id: r.id,
        reason: reason.trim(),
        evidenceFileId: evidence?.id ?? null,
      });
      toast('Marked as exception');
      onClose();
    } catch (cause) {
      setError(
        cause instanceof ApiError ? (cause.fieldError('reason') ?? cause.message) : String(cause),
      );
    }
  };

  return (
    <Dialog
      title="Mark as exception?"
      sub="It will no longer lower their leave score."
      onClose={onClose}
      onSubmit={() => void onSubmit()}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button cls="pri" type="submit">
            Mark as exception
          </Button>
        </>
      }
    >
      <div className="stack" style={{ gap: 16 }}>
        <p>
          {r.person.fullName}, {typeLabel(r.typeName).toLowerCase()}, {range(r)}.
        </p>
        <div className="call warn">
          <Icon name="info" size={16} />
          <span>{r.policy.breaks.join(' ')}</span>
        </div>
        <FileField
          label="Evidence"
          purpose="LEAVE_EXCEPTION_EVIDENCE"
          optional
          accept="image/*,.pdf"
          subjectUserId={r.person.id}
          value={evidence}
          onChange={setEvidence}
        />
        <Field label="Reason" error={error}>
          <Textarea
            required
            value={reason}
            placeholder="What happened and what you checked. Admin will see this, the employee will not."
            onChange={(e) => {
              setReason(e.currentTarget.value);
              setError('');
            }}
          />
        </Field>
        <p className="small">
          Policy allows exceptions only for a record error, a score applied by mistake, or a long or
          repeated genuine illness with evidence.
        </p>
      </div>
    </Dialog>
  );
}
