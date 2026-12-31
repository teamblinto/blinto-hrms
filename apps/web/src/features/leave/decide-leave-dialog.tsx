import { dayLabel, range, typeLabel } from '@repo/domain';
import { useState } from 'react';
import { useLocation } from 'react-router-dom';

import type { DialogRouteProps } from '@/app/dialog-url';
import { Button } from '@/design/button';
import { Call } from '@/design/call';
import { Dialog } from '@/design/dialog';
import { Field, Textarea } from '@/design/field';
import { MESSAGES } from '@/design/messages';
import { useToast } from '@/design/toast-context';
import { ApiError } from '@/lib/api-client';

import { useApprove, useLeaveRequest, useReject } from './api';
import { decisionNoteStore, handoverStore } from './form-store';

/** Approve / reject a leave request (screens.js:144-152); the request comes from the path. */
export default function DecideLeaveDialog({
  d,
  onClose,
}: DialogRouteProps): React.JSX.Element | null {
  const { pathname } = useLocation();
  const id = /^\/team\/([^/]+)$/.exec(pathname)?.[1] ?? '';
  const r = useLeaveRequest(id).data;
  const toast = useToast();
  const approve = useApprove();
  const reject = useReject();
  const [text, setText] = useState(decisionNoteStore.get());
  const [error, setError] = useState('');
  if (!r?.canDecide) return null;
  const approving = d === 'approve';
  // The page asks for the handover first; a link straight to this dialog has not (approveLeave).
  if (approving && r.isManagerStep && handoverStore.get() !== r.id) return null;
  const needReason = approving ? r.approveNeedsReason : true;
  const lead = `${r.person.fullName}, ${typeLabel(r.typeName)}, ${range(r)}`;

  const onSubmit = async () => {
    const value = text.trim();
    if (needReason && !value) {
      setError(MESSAGES.required);
      return;
    }
    try {
      if (approving) {
        await approve.mutateAsync({
          id: r.id,
          note: value || null,
          ...(r.isManagerStep ? { handoverConfirmed: true } : {}),
        });
        handoverStore.set('');
        toast(r.isManagerStep ? `Approved and sent to ${r.finalByLabel}` : 'Leave approved');
      } else {
        await reject.mutateAsync({ id: r.id, reason: value });
        toast('Leave rejected');
      }
      decisionNoteStore.set('');
      onClose();
    } catch (cause) {
      setError(
        cause instanceof ApiError
          ? (cause.fieldError(approving ? 'note' : 'reason') ?? cause.message)
          : String(cause),
      );
    }
  };

  const field = (label: string, optional: boolean, help?: string, placeholder?: string) => (
    <Field label={label} optional={optional} error={error} help={help}>
      <Textarea
        required={!optional}
        value={text}
        placeholder={placeholder}
        onChange={(e) => {
          setText(e.currentTarget.value);
          setError('');
        }}
      />
    </Field>
  );

  return (
    <Dialog
      title={approving ? 'Approve leave request?' : 'Reject leave request?'}
      onClose={onClose}
      onSubmit={() => void onSubmit()}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button cls={approving ? 'pri' : 'danger'} type="submit">
            {approving ? 'Approve request' : 'Reject request'}
          </Button>
        </>
      }
    >
      <div className="stack" style={{ gap: 16 }}>
        {approving ? (
          <>
            <p>
              {lead}, {dayLabel(r.days)}
              {r.splitText ? ` (${r.splitText})` : ''}.
            </p>
            <div className="calls">
              {r.clashNames.length ? (
                <Call kind="bad">{`Team calendar checked now: ${r.clashNames.join(', ')} already approved on these dates.`}</Call>
              ) : (
                <Call kind="ok">Team calendar checked now: no approved overlap.</Call>
              )}
            </div>
            {r.isManagerStep ? (
              <Call kind="info">{`After you approve, ${r.finalByLabel} makes the final decision.`}</Call>
            ) : null}
            {r.approveNeedsReason
              ? field('Exception reason', false, r.approveReasonHelp ?? undefined)
              : field('Note', true)}
          </>
        ) : (
          <>
            <p>{lead}. No balance is deducted, and the employee can ask for a review.</p>
            {field('Reason', false, undefined, 'Explain why. The employee will see this.')}
          </>
        )}
      </div>
    </Dialog>
  );
}
