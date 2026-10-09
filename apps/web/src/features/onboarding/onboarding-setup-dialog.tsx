import {
  type AuthenticatedUser,
  type GiftStatus,
  type Onboarding,
  ONBOARDING_DOCUMENT_NAME_MAX,
  ONBOARDING_DOCUMENTS_MAX,
} from '@repo/types';
import { useId, useState } from 'react';

import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Input, Radio, Select } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';
import { useToast } from '@/components/ui/toast-context';
import { useDirectory, useSaveOnboarding, useSetManager } from '@/data/queries';
import { can } from '@/features/auth/permissions';
import { useCurrentUser } from '@/features/auth/session-context';
import { ApiError } from '@/lib/api-client';
import { cn } from '@/lib/cn';

import { GIFT_OPTIONS } from './gift-options';

/** The documents most joiners are asked for, offered as one-click additions. */
const SUGGESTED_DOCUMENTS = [
  'National ID',
  'Passport-size photo',
  'CV',
  'Educational certificates',
  'Signed contract',
  'Bank account details',
];

type Step = 'manager' | 'documents' | 'gift' | 'review';

const STEP_TITLES: Record<Step, string> = {
  manager: 'Line manager',
  documents: 'Documents',
  gift: 'Welcome gift',
  review: 'Review',
};

interface DocumentRow {
  /** Stable for React, whether or not the row exists on the server yet. */
  key: string;
  id?: string;
  name: string;
  submitted: boolean;
}

let rowSequence = 0;

function newRow(name = ''): DocumentRow {
  rowSequence += 1;
  return { key: `new-${String(rowSequence)}`, name, submitted: false };
}

/** The rows that count: anything with a name. A blank row is an unfinished thought. */
function namedRows(rows: DocumentRow[]): DocumentRow[] {
  return rows.filter((row) => row.name.trim().length > 0);
}

/** Why the documents cannot be saved as they are, or null when they can. */
function documentsProblem(mode: 'list' | 'none', rows: DocumentRow[]): string | null {
  if (mode === 'none') {
    return null;
  }

  const named = namedRows(rows);

  if (named.length === 0) {
    return 'Add at least one document, or choose “None”.';
  }

  if (named.length > ONBOARDING_DOCUMENTS_MAX) {
    return `At most ${String(ONBOARDING_DOCUMENTS_MAX)} documents.`;
  }

  const seen = new Set<string>();

  for (const row of named) {
    const key = row.name.replace(/\s+/g, ' ').trim().toLocaleLowerCase();

    if (seen.has(key)) {
      return `“${row.name.trim()}” is listed twice.`;
    }

    seen.add(key);
  }

  return null;
}

export interface OnboardingSetupDialogProps {
  person: AuthenticatedUser;
  /** The current checklist when editing; null when setting one up for the first time. */
  existing: Onboarding | null;
  onClose: () => void;
}

/**
 * Setting up, or editing, a new joiner's onboarding.
 *
 * A short wizard rather than one long form, because each step is a different decision --
 * who they report to, what they owe, whether the gift has gone -- and a single screen with
 * all of it reads like paperwork. The line manager step appears only for whoever may set
 * one; it saves through the same endpoint as the reporting-line card, so the choice can be
 * changed later from the Managers page like any other.
 *
 * Documents are one list with two uses: what to submit, and -- the same names again, as
 * checkboxes -- what has been submitted. Choosing "None" hides both.
 */
export function OnboardingSetupDialog({
  existing,
  onClose,
  person,
}: OnboardingSetupDialogProps): React.JSX.Element {
  const viewer = useCurrentUser();
  const canSetManager = can(viewer, 'user:manage:manager');
  const steps: Step[] = canSetManager
    ? ['manager', 'documents', 'gift', 'review']
    : ['documents', 'gift', 'review'];

  const directory = useDirectory(canSetManager);
  const setManager = useSetManager();
  const save = useSaveOnboarding();
  const toast = useToast();
  const giftName = useId();
  const modeName = useId();

  const [step, setStep] = useState<Step>(steps[0] ?? 'documents');
  const [managerId, setManagerId] = useState(person.managerUserId ?? '');
  const [mode, setMode] = useState<'list' | 'none'>(
    existing?.documentsNotRequired ? 'none' : 'list',
  );
  const [rows, setRows] = useState<DocumentRow[]>(() =>
    existing && existing.documents.length > 0
      ? existing.documents.map((document) => ({
          key: document.id,
          id: document.id,
          name: document.name,
          submitted: document.submitted,
        }))
      : [newRow()],
  );
  const [gift, setGift] = useState<GiftStatus>(existing?.giftStatus ?? 'NOT_HANDED_OVER');
  const [problem, setProblem] = useState<string | null>(null);

  const index = steps.indexOf(step);
  const isLast = index === steps.length - 1;
  const saving = save.isPending || setManager.isPending;
  const named = namedRows(rows);
  const candidates = (directory.data ?? []).filter((candidate) => candidate.id !== person.id);
  const managerLabel =
    managerId === ''
      ? 'Nobody — their leave goes to HR'
      : managerId === person.id
        ? `${person.fullName} (their own manager)`
        : (candidates.find((candidate) => candidate.id === managerId)?.fullName ??
          person.managerName ??
          'Selected manager');

  function updateRow(key: string, changes: Partial<DocumentRow>): void {
    setRows((current) => current.map((row) => (row.key === key ? { ...row, ...changes } : row)));
  }

  function removeRow(key: string): void {
    setRows((current) => {
      const next = current.filter((row) => row.key !== key);
      // Never an empty list while "documents needed" is chosen: one blank row to type into.
      return next.length > 0 ? next : [newRow()];
    });
  }

  function addRow(name = ''): void {
    setRows((current) => {
      // A suggestion fills the first blank row rather than leaving it dangling above.
      const blank = name ? current.find((row) => row.name.trim() === '') : undefined;

      if (blank) {
        return current.map((row) => (row.key === blank.key ? { ...row, name } : row));
      }

      return [...current, newRow(name)];
    });
  }

  function next(): void {
    if (step === 'documents') {
      const reason = documentsProblem(mode, rows);

      if (reason) {
        setProblem(reason);
        return;
      }
    }

    setProblem(null);
    setStep(steps[index + 1] ?? step);
  }

  function back(): void {
    setProblem(null);
    setStep(steps[index - 1] ?? step);
  }

  async function submit(): Promise<void> {
    const reason = documentsProblem(mode, rows);

    if (reason) {
      setProblem(reason);
      setStep('documents');
      return;
    }

    setProblem(null);

    try {
      if (canSetManager && managerId !== (person.managerUserId ?? '')) {
        await setManager.mutateAsync({ id: person.id, managerUserId: managerId || null });
      }

      await save.mutateAsync({
        userId: person.id,
        body: {
          documentsNotRequired: mode === 'none',
          documents:
            mode === 'none'
              ? []
              : named.map((row) => ({
                  ...(row.id ? { id: row.id } : {}),
                  name: row.name.replace(/\s+/g, ' ').trim(),
                  submitted: row.submitted,
                })),
          giftStatus: gift,
        },
      });

      toast.success(existing ? 'Onboarding updated' : 'Onboarding set up', {
        description: `${person.firstName}’s checklist is on their dashboard.`,
      });
      onClose();
    } catch (cause) {
      const message = cause instanceof ApiError ? cause.message : 'Could not save the onboarding.';
      setProblem(message);
      toast.error('Not saved', { description: message });
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={existing ? `Edit onboarding — ${person.fullName}` : `Onboard ${person.fullName}`}
      description={`Step ${String(index + 1)} of ${String(steps.length)}: ${STEP_TITLES[step]}`}
      footer={
        <div className="flex w-full flex-col-reverse gap-2 sm:flex-row sm:justify-between">
          <Button variant="secondary" onClick={index === 0 ? onClose : back} disabled={saving}>
            {index === 0 ? 'Cancel' : 'Back'}
          </Button>
          {isLast ? (
            <Button onClick={() => void submit()} disabled={saving}>
              {saving ? 'Saving…' : existing ? 'Save changes' : 'Start onboarding'}
            </Button>
          ) : (
            <Button onClick={next}>Next</Button>
          )}
        </div>
      }
    >
      <ol className="mb-6 flex flex-wrap gap-2" aria-label="Steps">
        {steps.map((candidate, position) => (
          <li
            key={candidate}
            aria-current={candidate === step ? 'step' : undefined}
            className={cn(
              'rounded-full px-3 py-1 text-xs font-semibold',
              candidate === step
                ? 'bg-brand-500 text-white'
                : position < index
                  ? 'bg-brand-50 text-brand-700'
                  : 'bg-surface-subtle text-ink-500',
            )}
          >
            {position + 1}. {STEP_TITLES[candidate]}
          </li>
        ))}
      </ol>

      {step === 'manager' ? (
        <Field
          label="Reports to"
          hint="Their manager decides their leave. You can change this later from the Managers page."
        >
          {(props) => (
            <Select
              {...props}
              value={managerId}
              disabled={directory.isPending}
              placeholder="Nobody — their leave goes to HR"
              onChange={(event) => setManagerId(event.target.value)}
              options={[
                { value: person.id, label: `${person.fullName} (their own manager)` },
                ...candidates.map((candidate) => ({
                  value: candidate.id,
                  label: candidate.designation
                    ? `${candidate.fullName} — ${candidate.designation}`
                    : candidate.fullName,
                })),
              ]}
            />
          )}
        </Field>
      ) : null}

      {step === 'documents' ? (
        <div className="flex flex-col gap-5">
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-2 text-sm font-semibold tracking-wide text-ink-700">
              Documents to submit
            </legend>
            <div className="flex flex-wrap gap-x-6 gap-y-2">
              <Radio
                name={modeName}
                label="These documents"
                checked={mode === 'list'}
                onChange={() => setMode('list')}
              />
              <Radio
                name={modeName}
                label="None"
                checked={mode === 'none'}
                onChange={() => setMode('none')}
              />
            </div>
          </fieldset>

          {mode === 'list' ? (
            <>
              <ul className="flex flex-col gap-2">
                {rows.map((row, position) => (
                  <li key={row.key} className="flex items-center gap-2">
                    <Input
                      aria-label={`Document ${String(position + 1)}`}
                      placeholder="e.g. National ID"
                      value={row.name}
                      maxLength={ONBOARDING_DOCUMENT_NAME_MAX}
                      onChange={(event) => updateRow(row.key, { name: event.target.value })}
                    />
                    <button
                      type="button"
                      aria-label={`Remove document ${String(position + 1)}`}
                      onClick={() => removeRow(row.key)}
                      className="flex size-10 shrink-0 items-center justify-center rounded-lg border border-line-400 bg-white text-lg font-semibold text-ink-600 hover:border-danger-500 hover:text-danger-700"
                    >
                      −
                    </button>
                  </li>
                ))}
              </ul>

              <div className="flex flex-wrap items-center gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  className="rounded-lg"
                  disabled={rows.length >= ONBOARDING_DOCUMENTS_MAX}
                  onClick={() => addRow()}
                >
                  + Add document
                </Button>
                {SUGGESTED_DOCUMENTS.filter(
                  (suggestion) =>
                    !rows.some(
                      (row) =>
                        row.name.trim().toLocaleLowerCase() === suggestion.toLocaleLowerCase(),
                    ),
                ).map((suggestion) => (
                  <button
                    key={suggestion}
                    type="button"
                    onClick={() => addRow(suggestion)}
                    disabled={rows.length >= ONBOARDING_DOCUMENTS_MAX}
                    className="rounded-full bg-surface-subtle px-3 py-1 text-xs font-semibold text-ink-600 ring-1 ring-line-300 hover:bg-brand-50 hover:text-brand-700"
                  >
                    + {suggestion}
                  </button>
                ))}
              </div>

              {named.length > 0 ? (
                <fieldset className="flex flex-col gap-2 rounded-xl border border-line-300 bg-surface-subtle p-4">
                  <legend className="px-1 text-sm font-semibold tracking-wide text-ink-700">
                    Documents submitted
                  </legend>
                  {named.map((row) => (
                    <label
                      key={row.key}
                      className="inline-flex cursor-pointer items-center gap-2 text-sm text-ink-800"
                    >
                      <input
                        type="checkbox"
                        className="size-4 accent-brand-500"
                        checked={row.submitted}
                        onChange={(event) =>
                          updateRow(row.key, { submitted: event.target.checked })
                        }
                      />
                      <span className={cn(row.submitted && 'text-ink-400 line-through')}>
                        {row.name.trim()}
                      </span>
                    </label>
                  ))}
                </fieldset>
              ) : null}
            </>
          ) : (
            <p className="rounded-lg bg-surface-subtle px-4 py-3 text-sm text-ink-500">
              No documents are needed from {person.firstName}.
            </p>
          )}
        </div>
      ) : null}

      {step === 'gift' ? (
        <fieldset className="flex flex-col gap-3">
          <legend className="mb-1 text-sm font-semibold tracking-wide text-ink-700">
            Has the welcome gift been handed over?
          </legend>
          {GIFT_OPTIONS.map((option) => (
            <Radio
              key={option.value}
              name={giftName}
              label={option.label}
              checked={gift === option.value}
              onChange={() => setGift(option.value)}
            />
          ))}
          <p className="text-xs leading-relaxed text-ink-400">
            “Not handed over” keeps onboarding open until it is; “N/A” closes this line.
          </p>
        </fieldset>
      ) : null}

      {step === 'review' ? (
        <dl className="flex flex-col gap-4 text-sm">
          {canSetManager ? <ReviewRow label="Line manager" value={managerLabel} /> : null}
          <ReviewRow
            label="Documents"
            value={
              mode === 'none'
                ? 'None needed'
                : named
                    .map((row) => `${row.name.trim()}${row.submitted ? ' (submitted)' : ''}`)
                    .join(', ')
            }
          />
          <ReviewRow
            label="Welcome gift"
            value={GIFT_OPTIONS.find((option) => option.value === gift)?.label ?? gift}
          />
          <ReviewRow
            label="Telegram"
            value={
              person.telegramLinked
                ? 'Connected. They are invited to the team group, if one is set up.'
                : 'They connect it from their profile; the bot then invites them to the team group.'
            }
          />
        </dl>
      ) : null}

      {problem ? (
        <p role="alert" className="mt-4 text-sm font-semibold text-danger-500">
          {problem}
        </p>
      ) : null}
    </Modal>
  );
}

function ReviewRow({ label, value }: { label: string; value: string }): React.JSX.Element {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-xs font-semibold tracking-wide text-ink-400 uppercase">{label}</dt>
      <dd className="font-medium wrap-break-word text-ink-800">{value}</dd>
    </div>
  );
}
