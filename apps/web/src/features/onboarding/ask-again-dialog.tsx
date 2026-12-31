import { useState } from 'react';

import type { DialogRouteProps } from '@/app/dialog-url';
import { Button } from '@/design/button';
import { Dialog } from '@/design/dialog';
import { Field, Textarea } from '@/design/field';
import { MESSAGES } from '@/design/messages';
import { useToast } from '@/design/toast-context';
import { ApiError, errorText } from '@/lib/api-client';
import { runSave } from '@/lib/run-save';

import { useInformationStep, usePersonInformation } from './api';

/** "Ask for the information again?" (`again`, onboarding.js). */
export default function AskAgainDialog({
  params,
  onClose,
}: DialogRouteProps): React.JSX.Element | null {
  const id = params.get('id');
  const toast = useToast();
  const { data: info } = usePersonInformation(id);
  const step = useInformationStep(id ?? '');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  if (!info?.canCheck && !step.isPending) return null;
  const name = info?.person.fullName ?? '';

  return (
    <Dialog
      title="Ask for the information again?"
      sub={name}
      onClose={onClose}
      onSubmit={() => {
        if (!note.trim()) {
          setError(MESSAGES.required);
          return;
        }
        runSave(
          step,
          { step: 'ask-again', note: note.trim() },
          {
            onSuccess: () => {
              onClose();
              toast(`Request sent to ${name}`);
            },
            onError: (cause) => {
              const message = cause instanceof ApiError ? cause.fieldError('note') : undefined;
              if (message) setError(message);
              else toast(errorText(cause));
            },
          },
        );
      }}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button cls="pri" type="submit" disabled={step.isPending}>
            Send request
          </Button>
        </>
      }
    >
      <div className="form">
        <Field
          label="What needs to change"
          full
          error={error}
          help={`${name} sees this in the Inbox.`}
        >
          <Textarea
            required
            maxLength={200}
            placeholder="e.g. Add your full address, with the area and city."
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
