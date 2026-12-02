import { clock, wd } from '@repo/domain';
import { useState } from 'react';

import type { DialogRouteProps } from '@/app/dialog-url';
import { Button } from '@/design/button';
import { Checkbox } from '@/design/checkbox';
import { Dialog } from '@/design/dialog';
import { Field, Textarea } from '@/design/field';
import { MESSAGES } from '@/design/messages';
import { useToast } from '@/design/toast-context';
import { ApiError } from '@/lib/api-client';

import { useCorrections, useReviewCorrection } from './api';

const span = (a: number | null, b: number | null, none: string) =>
  `${a === null ? 'None' : clock(a)} to ${b === null ? none : clock(b)}`;

/** Approve (`fixyes`) or reject (`fixno`) a correction (attendance.js:148-152, 166-171). */
export default function ReviewCorrectionDialog({
  d,
  params,
  onClose,
}: DialogRouteProps): React.JSX.Element | null {
  const yes = d === 'fixyes';
  const { data } = useCorrections();
  const c = data?.find((x) => x.id === params.get('id') && x.canReview);
  const review = useReviewCorrection();
  const toast = useToast();
  const [asExc, setAsExc] = useState(false);
  const [text, setText] = useState('');
  const [error, setError] = useState('');

  if (!c) return null;
  const exception = c.kind === 'EXCEPTION';
  const noun = exception ? 'exception' : 'correction';
  const action = `${yes ? 'Approve' : 'Reject'} ${noun}`;

  const submit = async () => {
    if (!yes && !text.trim()) return setError(MESSAGES.required);
    try {
      await review.mutateAsync({
        id: c.id,
        yes,
        body: yes ? { note: text.trim() || null, asException: asExc } : { reason: text.trim() },
      });
      const asExceptionNow = exception || (yes && asExc);
      toast(
        yes
          ? asExceptionNow
            ? 'Exception approved'
            : 'Attendance corrected'
          : exception
            ? 'Exception rejected'
            : 'Correction rejected',
      );
      onClose();
    } catch (err) {
      const msg = err instanceof ApiError ? (err.fieldError('reason') ?? err.message) : '';
      if (err instanceof ApiError && err.fieldError('reason')) setError(msg);
      else {
        toast(msg || 'Something went wrong. Try again.');
        onClose();
      }
    }
  };

  return (
    <Dialog
      title={`${action}?`}
      onClose={onClose}
      onSubmit={() => {
        void submit();
      }}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button cls={yes ? 'pri' : 'danger'} type="submit" disabled={review.isPending}>
            {action}
          </Button>
        </>
      }
    >
      <div className="stack" style={{ gap: 16 }}>
        <p>
          {c.person.fullName}, {wd(c.date)}.
        </p>
        <dl className="kv">
          <div>
            <dt>Recorded</dt>
            <dd>{span(c.recordedIn, c.recordedOut, 'none')}</dd>
          </div>
          <div>
            <dt>Requested</dt>
            <dd>
              {exception
                ? `Exception${c.evidence ? `, ${c.evidence.name}` : ''}`
                : span(c.requestedIn, c.requestedOut, 'now')}
            </dd>
          </div>
        </dl>
        {yes && c.canMarkAsException ? (
          <Checkbox
            name="asexc"
            checked={asExc}
            onChange={(e) => {
              setAsExc(e.currentTarget.checked);
            }}
          >
            Mark as exception instead. Keep the recorded time and count the day as on time.
          </Checkbox>
        ) : null}
        {yes ? (
          <Field label="Note" optional>
            <Textarea
              name="reason"
              maxLength={500}
              value={text}
              onChange={(e) => {
                setText(e.currentTarget.value);
              }}
            />
          </Field>
        ) : (
          <Field label="Reason" error={error}>
            <Textarea
              name="reason"
              required
              maxLength={500}
              placeholder="Explain why. The employee will see this."
              value={text}
              onChange={(e) => {
                setText(e.currentTarget.value);
                setError('');
              }}
            />
          </Field>
        )}
      </div>
    </Dialog>
  );
}
