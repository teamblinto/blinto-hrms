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

import { useDecideWarning, useLateRecord } from './api';
import { lateText } from './warning-parts';

/** Confirm or withdraw (`warn`, late.js); `?id=` is `{warning}|yes` or `{warning}|no`. */
export default function DecideWarningDialog({
  params,
  onClose,
}: DialogRouteProps): React.JSX.Element | null {
  const [id, yes] = (params.get('id') ?? '').split('|');
  const userId = /^\/team-attendance\/late\/([^/]+)$/.exec(useLocation().pathname)?.[1] ?? '';
  const w = useLateRecord(userId).data?.warnings.find((x) => x.id === id);
  const decide = useDecideWarning();
  const toast = useToast();
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  if (!w?.canDecide) return null;
  const confirm = yes === 'yes';
  const answer = w.events.find((e) => e.kind === 'RESPONDED');

  const onSubmit = async () => {
    if (!confirm && !note.trim()) {
      setError(MESSAGES.required);
      return;
    }
    try {
      await decide.mutateAsync({ id: w.id, confirm, note: note.trim() || null });
      toast(confirm ? 'Warning confirmed' : 'Warning withdrawn');
      onClose();
    } catch (cause) {
      setError(
        cause instanceof ApiError ? (cause.fieldError('note') ?? cause.message) : String(cause),
      );
    }
  };

  return (
    <Dialog
      title={confirm ? 'Confirm formal warning?' : 'Withdraw warning?'}
      onClose={onClose}
      onSubmit={() => void onSubmit()}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button cls={confirm ? 'danger' : 'pri'} type="submit" disabled={decide.isPending}>
            {confirm ? 'Confirm warning' : 'Withdraw warning'}
          </Button>
        </>
      }
    >
      <div className="stack" style={{ gap: 16 }}>
        <p>
          {w.person.fullName}, {lateText(w)}
        </p>
        {answer ? (
          <Call kind="info">{`Employee responded: ${answer.text}`}</Call>
        ) : (
          <Call kind="warn">The employee has not responded yet.</Call>
        )}
        <p className="small">
          Check the records, approved leave, corrections and exceptions first.
        </p>
        <Field label={confirm ? 'Note' : 'Reason'} optional={confirm} error={error}>
          <Textarea
            required={!confirm}
            maxLength={500}
            placeholder={confirm ? 'The employee will see this' : 'Why the warning is withdrawn'}
            value={note}
            onChange={(e) => {
              setNote(e.currentTarget.value);
              setError('');
            }}
          />
        </Field>
      </div>
    </Dialog>
  );
}
