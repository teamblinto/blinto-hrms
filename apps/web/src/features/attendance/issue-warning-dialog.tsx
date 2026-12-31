import { dayLabel } from '@repo/domain';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';

import type { DialogRouteProps } from '@/app/dialog-url';
import { Button } from '@/design/button';
import { Call } from '@/design/call';
import { Dialog } from '@/design/dialog';
import { Field, Textarea } from '@/design/field';
import { MESSAGES } from '@/design/messages';
import { useToast } from '@/design/toast-context';
import { Who } from '@/design/who';
import { ApiError } from '@/lib/api-client';
import { useToday } from '@/lib/clock';

import { useIssueWarning, useLateRecord } from './api';
import { LateDayChips, monthName } from './warning-parts';

/** "Issue attendance warning?" (`warnnew`, late.js); `?id=` is the person. */
export default function IssueWarningDialog({
  params,
  onClose,
}: DialogRouteProps): React.JSX.Element | null {
  const r = useLateRecord(params.get('id') ?? '').data;
  const month = useToday().slice(0, 7);
  const issue = useIssueWarning();
  const toast = useToast();
  const navigate = useNavigate();
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  if (!r?.canWarn) return null;
  const p = r.person;

  const onSubmit = async () => {
    if (!message.trim()) {
      setError(MESSAGES.required);
      return;
    }
    try {
      await issue.mutateAsync({ userId: p.id, message: message.trim() });
      toast(`Warning sent to ${p.fullName}`);
      // HR lands on the record, where the next steps show.
      void navigate(`/team-attendance/late/${p.id}`);
    } catch (cause) {
      setError(
        cause instanceof ApiError ? (cause.fieldError('message') ?? cause.message) : String(cause),
      );
    }
  };

  return (
    <Dialog
      title="Issue attendance warning?"
      onClose={onClose}
      onSubmit={() => void onSubmit()}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button cls="danger" type="submit" disabled={issue.isPending}>
            Issue warning
          </Button>
        </>
      }
    >
      <div className="stack" style={{ gap: 16 }}>
        <Who person={p} sub={p.departmentName ?? ''} />
        <div>
          <p className="lab">
            {dayLabel(r.lateThisMonth)} late in {monthName(month)}, {r.limit} allowed
          </p>
          <LateDayChips
            days={r.days
              .filter((d) => d.day.date.startsWith(month))
              .map((d) => ({ date: d.day.date, clockIn: d.day.clockIn }))
              .reverse()}
          />
        </div>
        {r.lateThisMonth < r.warnFrom ? (
          <Call kind="warn">{`The policy asks for a formal warning from ${String(r.warnFrom)} late days. This one is earlier.`}</Call>
        ) : null}
        <Field label="Message to the employee" error={error}>
          <Textarea
            required
            maxLength={500}
            placeholder="What was late and what you expect"
            value={message}
            onChange={(e) => {
              setMessage(e.currentTarget.value);
              setError('');
            }}
          />
        </Field>
        <p className="small">
          It goes to their Inbox. It also shows on their dashboard. They can respond before you
          confirm or withdraw it.
        </p>
      </div>
    </Dialog>
  );
}
