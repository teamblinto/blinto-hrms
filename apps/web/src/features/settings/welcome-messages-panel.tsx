import {
  DEFAULT_DIRECT_WELCOME,
  DEFAULT_GROUP_WELCOME,
  type ReminderSettings,
  WELCOME_FIELD_HELP,
  WELCOME_FIELDS,
  WELCOME_TEMPLATE_MAX,
  type WelcomeField,
  welcomeLines,
  welcomeRole,
  welcomeTemplateProblem,
  type WelcomeValues,
} from '@repo/types';
import { type FormEvent, useId, useRef, useState } from 'react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/input';
import { useToast } from '@/components/ui/toast-context';
import { useOrganizationSettings, useSetWelcomeMessages } from '@/data/queries';
import { ApiError } from '@/lib/api-client';
import { cn } from '@/lib/cn';

export interface WelcomeMessagesPanelProps {
  settings: ReminderSettings;
}

/** Somebody to preview the messages with: plausible, and plainly an example. */
function sampleValues(company: string, group: string): WelcomeValues {
  return {
    name: 'Imran Hossain',
    firstName: 'Imran',
    company,
    role: welcomeRole('Software Engineer', 'Engineering'),
    designation: 'Software Engineer',
    department: 'Engineering',
    manager: 'Tanvir Ahmed',
    group,
  };
}

/**
 * The two messages the bot sends when a new joiner arrives in the team group, as an
 * administrator wants them worded.
 *
 * Each editor shows the message filled in for an example employee as it is typed, using the
 * same parser the server sends with -- so a line that would be left out for somebody
 * without a manager is left out of the preview too, when the example has none. Both are
 * saved together; "Reset to default" puts the built-in wording back in the box, and saving
 * it stores "default" rather than a copy, so later improvements to it still arrive.
 */
export function WelcomeMessagesPanel({ settings }: WelcomeMessagesPanelProps): React.JSX.Element {
  const toast = useToast();
  const save = useSetWelcomeMessages();
  const organization = useOrganizationSettings();
  const company = organization.data?.organizationName ?? 'your company';
  const group = settings.telegramTeamGroupTitle ?? 'the team group';

  const [groupTemplate, setGroupTemplate] = useState(
    settings.teamGroupWelcomeTemplate ?? DEFAULT_GROUP_WELCOME,
  );
  const [directTemplate, setDirectTemplate] = useState(
    settings.teamGroupDirectWelcomeTemplate ?? DEFAULT_DIRECT_WELCOME,
  );
  const [withoutManager, setWithoutManager] = useState(false);

  const groupProblem = welcomeTemplateProblem(groupTemplate);
  const directProblem = welcomeTemplateProblem(directTemplate);
  const changed =
    groupTemplate !== (settings.teamGroupWelcomeTemplate ?? DEFAULT_GROUP_WELCOME) ||
    directTemplate !== (settings.teamGroupDirectWelcomeTemplate ?? DEFAULT_DIRECT_WELCOME);
  const values = { ...sampleValues(company, group), ...(withoutManager ? { manager: null } : {}) };

  async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();

    try {
      await save.mutateAsync({ groupTemplate, directTemplate });
      toast.success('Welcome messages saved', {
        description: 'The next new joiner is welcomed with them.',
      });
    } catch (cause) {
      toast.error('Not saved', {
        description: cause instanceof ApiError ? cause.message : 'Could not save the messages.',
      });
    }
  }

  return (
    <form
      onSubmit={(event) => void submit(event)}
      className="flex flex-col gap-5 rounded-xl border border-line-300 bg-surface-subtle px-4 py-4"
    >
      <div>
        <p className="text-sm font-semibold text-ink-800">Welcome messages</p>
        <p className="mt-1 max-w-prose text-sm text-ink-500">
          What the bot says when a new joiner enters the team group: a welcome in the group, and a
          note in their own chat. Employees who were already here get a short hello instead.
        </p>
      </div>

      <TemplateEditor
        label="Welcome in the team group"
        value={groupTemplate}
        onChange={setGroupTemplate}
        fallback={DEFAULT_GROUP_WELCOME}
        problem={groupProblem}
        values={values}
        mentionName
      />
      <TemplateEditor
        label="Note to the new joiner"
        value={directTemplate}
        onChange={setDirectTemplate}
        fallback={DEFAULT_DIRECT_WELCOME}
        problem={directProblem}
        values={values}
      />

      <div className="flex flex-col gap-3 border-t border-line-300 pt-4 sm:flex-row sm:items-center sm:justify-between">
        <label className="flex items-center gap-2 text-sm text-ink-600">
          <input
            type="checkbox"
            className="size-4 accent-brand-500"
            checked={withoutManager}
            onChange={(event) => setWithoutManager(event.target.checked)}
          />
          Preview somebody without a manager
        </label>
        <Button
          type="submit"
          className="w-full rounded-lg sm:w-auto"
          disabled={!changed || save.isPending || groupProblem !== null || directProblem !== null}
        >
          {save.isPending ? 'Saving…' : 'Save welcome messages'}
        </Button>
      </div>
    </form>
  );
}

interface TemplateEditorProps {
  label: string;
  value: string;
  onChange: (next: string) => void;
  fallback: string;
  problem: string | null;
  values: WelcomeValues;
  /** In the group, `{name}` is a mention; the preview shows it as one. */
  mentionName?: boolean;
}

function TemplateEditor({
  fallback,
  label,
  mentionName = false,
  onChange,
  problem,
  value,
  values,
}: TemplateEditorProps): React.JSX.Element {
  const id = useId();
  const problemId = useId();
  const box = useRef<HTMLTextAreaElement>(null);

  /** Puts a placeholder where the cursor is, rather than making somebody type braces. */
  function insert(field: WelcomeField): void {
    const element = box.current;
    const token = `{${field}}`;
    const start = element?.selectionStart ?? value.length;
    const end = element?.selectionEnd ?? value.length;

    onChange(value.slice(0, start) + token + value.slice(end));
    requestAnimationFrame(() => {
      element?.focus();
      element?.setSelectionRange(start + token.length, start + token.length);
    });
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <label htmlFor={id} className="text-sm font-medium text-ink-700">
            {label}
          </label>
          {value === fallback ? <Badge tone="neutral">Default</Badge> : null}
        </div>
        <button
          type="button"
          className="text-xs font-semibold text-brand-650 underline disabled:text-ink-300 disabled:no-underline"
          disabled={value === fallback}
          onClick={() => onChange(fallback)}
        >
          Reset to default
        </button>
      </div>

      <div className="grid gap-3 lg:grid-cols-2">
        <div className="flex flex-col gap-2">
          <Textarea
            id={id}
            ref={box}
            rows={9}
            value={value}
            maxLength={WELCOME_TEMPLATE_MAX}
            aria-invalid={problem !== null}
            aria-describedby={problem ? problemId : undefined}
            onChange={(event) => onChange(event.target.value)}
            className="font-mono text-[13px] leading-relaxed"
          />
          <div className="flex flex-wrap gap-1.5" aria-label={`Insert a placeholder into ${label}`}>
            {WELCOME_FIELDS.map((field) => (
              <button
                key={field}
                type="button"
                title={WELCOME_FIELD_HELP[field]}
                className="rounded-md bg-white px-2 py-1 font-mono text-xs text-ink-700 ring-1 ring-line-300 hover:text-brand-700 hover:ring-brand-200"
                onClick={() => insert(field)}
              >
                {`{${field}}`}
              </button>
            ))}
          </div>
          {problem ? (
            <p id={problemId} role="alert" className="text-xs font-medium text-danger-700">
              {problem}
            </p>
          ) : (
            <p className="text-xs text-ink-400">
              *text* is bold. A line whose placeholder has no value is left out.
            </p>
          )}
        </div>

        <TelegramPreview template={value} values={values} mentionName={mentionName} />
      </div>
    </div>
  );
}

/** The message as Telegram will show it, filled in for the example employee. */
function TelegramPreview({
  mentionName,
  template,
  values,
}: {
  template: string;
  values: WelcomeValues;
  mentionName: boolean;
}): React.JSX.Element {
  const lines = welcomeLines(template, values);

  return (
    <figure className="flex flex-col gap-1.5">
      <figcaption className="text-xs font-semibold tracking-wide text-ink-400 uppercase">
        Preview
      </figcaption>
      <div className="rounded-2xl rounded-tl-sm bg-[#182533] px-4 py-3 text-sm leading-relaxed text-white shadow-panel">
        {lines.length === 0 ? (
          <p className="text-white/50">Nothing to send.</p>
        ) : (
          lines.map((line, index) => (
            // Lines have no identity beyond their place; the preview is rebuilt whole.
            <p key={index} className="min-h-[1lh] break-words whitespace-pre-wrap">
              {line.map((segment, part) => {
                const text = segment.kind === 'text' ? segment.text : (values[segment.field] ?? '');
                const isMention =
                  segment.kind === 'field' && segment.field === 'name' && mentionName;

                return (
                  <span
                    key={part}
                    className={cn(segment.bold && 'font-bold', isMention && 'text-[#6ab3f3]')}
                  >
                    {text}
                  </span>
                );
              })}
            </p>
          ))
        )}
      </div>
    </figure>
  );
}
