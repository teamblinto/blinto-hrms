import type { Poll } from '@repo/types';
import { type FormEvent, useState } from 'react';

import closeMuted from '@/assets/icons/close-muted.svg';
import plusDark from '@/assets/icons/plus-dark.svg';
import { Button, IconButton } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Icon } from '@/components/ui/icon';
import { Input, Textarea, Toggle } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';
import { useCreatePoll, useUpdatePoll } from '@/data/queries';
import { ApiError } from '@/lib/api-client';

export interface PollDialogProps {
  /** Supplied when editing. The caller mounts the dialog fresh, so state initialises from it. */
  poll?: Poll | null;
  onClose: () => void;
}

/** At least two answers, because a poll with one asks nothing. */
const MINIMUM_ANSWERS = 2;
/**
 * Beyond ten the percentages are all single digits and the result stops distinguishing
 * anything -- which is usually a sign the question wanted a different shape. The server
 * refuses more, so the form stops here rather than letting somebody write an eleventh and
 * lose it on submit.
 */
const MAXIMUM_ANSWERS = 10;

/** `YYYY-MM-DDTHH:MM` in local time, which is what a `datetime-local` input expects. */
function toLocalInput(iso: string): string {
  const value = new Date(iso);
  const pad = (part: number): string => String(part).padStart(2, '0');

  return `${String(value.getFullYear())}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}T${pad(value.getHours())}:${pad(value.getMinutes())}`;
}

interface AnswerDraft {
  /** Stable across reorders and removals, so React keeps the right input focused. */
  key: string;
  label: string;
}

function draftsFrom(poll: Poll | null): AnswerDraft[] {
  if (!poll) {
    return [
      { key: 'answer-1', label: '' },
      { key: 'answer-2', label: '' },
    ];
  }

  return poll.options.map((option) => ({ key: option.id, label: option.label }));
}

/**
 * Composing a poll, or correcting one nobody has answered yet.
 *
 * The dialog is only ever opened for an editable poll: once a vote exists, the question and
 * its answers are frozen, because rewording an answer somebody already chose changes what
 * their vote meant and nothing in the result would show that it had happened.
 */
export function PollDialog({ onClose, poll = null }: PollDialogProps): React.JSX.Element {
  const create = useCreatePoll();
  const update = useUpdatePoll();

  const editing = poll !== null;

  const [question, setQuestion] = useState(poll?.question ?? '');
  const [description, setDescription] = useState(poll?.description ?? '');
  const [answers, setAnswers] = useState<AnswerDraft[]>(draftsFrom(poll));
  const [closes, setCloses] = useState(poll?.closesAt !== undefined && poll?.closesAt !== null);
  const [closesAt, setClosesAt] = useState(poll?.closesAt ? toLocalInput(poll.closesAt) : '');
  const [error, setError] = useState<string | null>(null);

  const saving = create.isPending || update.isPending;

  function setAnswer(key: string, label: string): void {
    setAnswers((current) => current.map((row) => (row.key === key ? { ...row, label } : row)));
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setError(null);

    // Blank rows are dropped rather than rejected: somebody who added a row and changed
    // their mind has not made a mistake worth an error message.
    const options = answers.map((row) => row.label.trim()).filter((label) => label.length > 0);

    if (options.length < MINIMUM_ANSWERS) {
      setError('A poll needs at least two answers to choose between.');

      return;
    }

    const body = {
      question,
      description: description.trim(),
      options,
      closesAt: closes && closesAt ? new Date(closesAt).toISOString() : null,
    };

    try {
      if (editing) {
        await update.mutateAsync({ id: poll.id, body });
      } else {
        await create.mutateAsync(body);
      }

      onClose();
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.message : 'Could not save the poll.');
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={editing ? 'Edit poll' : 'New poll'}
      description={
        editing
          ? 'Nobody has answered yet, so the question and its answers can still change.'
          : 'Ask the organisation a question. Everybody can answer once, and can change their answer while the poll is open.'
      }
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" form="poll-form" disabled={saving}>
            {saving ? 'Saving…' : editing ? 'Save changes' : 'Open poll'}
          </Button>
        </>
      }
    >
      <form
        id="poll-form"
        onSubmit={(event) => void handleSubmit(event)}
        className="flex flex-col gap-5"
      >
        {error ? (
          <p role="alert" className="rounded-lg bg-danger-50 px-4 py-3 text-sm text-danger-700">
            {error}
          </p>
        ) : null}

        <Field label="Question" required>
          {(props) => (
            <Input
              {...props}
              required
              maxLength={300}
              placeholder="e.g., Which Friday suits the team lunch?"
              value={question}
              onChange={(event) => setQuestion(event.target.value)}
            />
          )}
        </Field>

        <Field
          label="Context"
          hint="Optional. Why you are asking, and what the answers will decide."
        >
          {(props) => (
            <Textarea
              {...props}
              rows={3}
              placeholder="Anything the answers depend on…"
              value={description}
              onChange={(event) => setDescription(event.target.value)}
            />
          )}
        </Field>

        <div className="flex flex-col gap-3">
          <p className="text-sm font-semibold tracking-wide text-ink-700">
            Answers
            <span className="text-danger-500" aria-hidden="true">
              {' '}
              *
            </span>
          </p>

          {answers.map((answer, index) => (
            <div key={answer.key} className="flex min-w-0 items-center gap-2">
              <Input
                required={index < MINIMUM_ANSWERS}
                maxLength={200}
                aria-label={`Answer ${String(index + 1)}`}
                placeholder={`Answer ${String(index + 1)}`}
                value={answer.label}
                onChange={(event) => setAnswer(answer.key, event.target.value)}
              />
              {/* Removable only down to the minimum, so the form cannot reach a state the
                  server would refuse. */}
              {answers.length > MINIMUM_ANSWERS ? (
                <IconButton
                  label={`Remove answer ${String(index + 1)}`}
                  onClick={() => {
                    setAnswers((current) => current.filter((row) => row.key !== answer.key));
                  }}
                >
                  <Icon src={closeMuted} size={14} />
                </IconButton>
              ) : null}
            </div>
          ))}

          {answers.length < MAXIMUM_ANSWERS ? (
            <Button
              type="button"
              variant="secondary"
              className="self-start rounded-lg"
              leadingIcon={<Icon src={plusDark} size={12} />}
              onClick={() => {
                setAnswers((current) => [
                  ...current,
                  { key: `answer-${String(Date.now())}`, label: '' },
                ]);
              }}
            >
              Add answer
            </Button>
          ) : (
            <p className="text-xs text-ink-400">
              Ten answers is the most a single poll can distinguish between.
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg bg-surface-subtle p-4">
          <div>
            <p className="text-base font-medium text-ink-800">Close automatically</p>
            <p className="text-sm text-ink-400">
              Voting stops at the time you pick. Otherwise the poll runs until you close it.
            </p>
          </div>
          <Toggle checked={closes} onChange={setCloses} label="Close automatically" />
        </div>

        {closes ? (
          <Field label="Closes at" required>
            {(props) => (
              <Input
                {...props}
                required
                type="datetime-local"
                // A time already past would open a poll that is closed: a question on screen
                // that nobody can answer, for no visible reason.
                min={toLocalInput(new Date().toISOString())}
                value={closesAt}
                onChange={(event) => setClosesAt(event.target.value)}
              />
            )}
          </Field>
        ) : null}
      </form>
    </Modal>
  );
}
