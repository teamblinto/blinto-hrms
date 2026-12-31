import { dayLabel } from '@repo/domain';
import { useState } from 'react';

import type { DialogRouteProps } from '@/app/dialog-url';
import { Button } from '@/design/button';
import { Dialog } from '@/design/dialog';
import { Field, Textarea } from '@/design/field';
import { MESSAGES } from '@/design/messages';
import { useToast } from '@/design/toast-context';
import { ApiError } from '@/lib/api-client';

import { useMyWarnings, useRespondWarning } from './api';
import { LateDayChips, monthName, WarningTalk } from './warning-parts';

/** "Respond to the warning" (`warnreply`, late.js). */
export default function WarningResponseDialog({
  params,
  onClose,
}: DialogRouteProps): React.JSX.Element | null {
  const w = useMyWarnings().data?.find((x) => x.id === params.get('id') && x.status === 'ISSUED');
  const respond = useRespondWarning();
  const toast = useToast();
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  if (!w) return null;

  const onSubmit = async () => {
    if (!text.trim()) {
      setError(MESSAGES.required);
      return;
    }
    try {
      await respond.mutateAsync({ id: w.id, text: text.trim() });
      toast('Response sent to HR');
      onClose();
    } catch (cause) {
      setError(
        cause instanceof ApiError ? (cause.fieldError('text') ?? cause.message) : String(cause),
      );
    }
  };

  return (
    <Dialog
      title="Respond to the warning"
      onClose={onClose}
      onSubmit={() => void onSubmit()}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button cls="pri" type="submit" disabled={respond.isPending}>
            Send to HR
          </Button>
        </>
      }
    >
      <div className="stack" style={{ gap: 16 }}>
        <WarningTalk w={w} />
        <div>
          <p className="lab">
            {dayLabel(w.lateDays)} late in {monthName(w.month)}
          </p>
          <LateDayChips days={w.days} />
        </div>
      </div>
      <div className="form" style={{ marginTop: 16 }}>
        <Field label="Your response" full error={error}>
          <Textarea
            required
            maxLength={500}
            placeholder="What happened. HR reads this before deciding."
            value={text}
            onChange={(e) => {
              setText(e.currentTarget.value);
              setError('');
            }}
          />
        </Field>
      </div>
    </Dialog>
  );
}
