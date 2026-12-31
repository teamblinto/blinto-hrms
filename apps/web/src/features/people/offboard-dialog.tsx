import { canOffboard } from '@repo/domain';
import { useState } from 'react';

import type { DialogRouteProps } from '@/app/dialog-url';
import { Button } from '@/design/button';
import { DatePicker } from '@/design/date-picker';
import { Dialog } from '@/design/dialog';
import { Field, Textarea } from '@/design/field';
import { useToast } from '@/design/toast-context';
import { useActor } from '@/features/auth';
import { ApiError, errorText } from '@/lib/api-client';
import { useToday } from '@/lib/clock';
import { runSave } from '@/lib/run-save';

import { useMember, useOffboard } from './api';

/** "Offboard team member?" (`offboard`, people.js). */
export default function OffboardDialog({
  params,
  onClose,
}: DialogRouteProps): React.JSX.Element | null {
  const id = params.get('id') ?? '';
  const actor = useActor();
  const today = useToday();
  const toast = useToast();
  const { data: p } = useMember(id);
  const offboard = useOffboard(id);
  const [day, setDay] = useState(today);
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  if (!p || p.former || p.isLead || !canOffboard(actor, p)) return null;

  return (
    <Dialog
      title="Offboard team member?"
      sub="They keep access until the end of that day."
      onClose={onClose}
      onSubmit={() => {
        runSave(
          offboard,
          { lastWorkingDay: day, note: note.trim() || null },
          {
            onSuccess: () => {
              onClose();
              toast(`${p.fullName} is being offboarded`);
            },
            onError: (cause) => {
              const message =
                cause instanceof ApiError ? cause.fieldError('lastWorkingDay') : undefined;
              if (message) setError(message);
              else toast(errorText(cause));
            },
          },
        );
      }}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button cls="danger" type="submit" disabled={offboard.isPending}>
            Offboard
          </Button>
        </>
      }
    >
      <div className="form">
        <p className="full">{[p.fullName, p.jobTitle].filter(Boolean).join(', ')}.</p>
        <Field label="Last working day" error={error}>
          <DatePicker
            required
            value={day}
            onChange={(d) => {
              setDay(d);
              setError('');
            }}
          />
        </Field>
        <Field label="Note" optional full>
          <Textarea
            maxLength={1000}
            placeholder="Reason, handover or final settlement notes"
            value={note}
            onChange={(e) => {
              setNote(e.currentTarget.value);
            }}
          />
        </Field>
      </div>
    </Dialog>
  );
}
