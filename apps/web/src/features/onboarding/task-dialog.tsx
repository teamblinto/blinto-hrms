import { isOff, addDays, linksIn } from '@repo/domain';
import type { OnboardingSetup, TaskKind, TaskType } from '@repo/types';
import { useEffect, useRef, useState } from 'react';

import type { DialogRouteProps } from '@/app/dialog-url';
import { Button } from '@/design/button';
import { DatePicker } from '@/design/date-picker';
import { Dialog } from '@/design/dialog';
import { Field, Input, Textarea, UnitInput } from '@/design/field';
import { Icon } from '@/design/icons';
import { MESSAGES } from '@/design/messages';
import { Select } from '@/design/select';
import { useToast } from '@/design/toast-context';
import { ApiError, errorText } from '@/lib/api-client';
import { useToday } from '@/lib/clock';
import { useHolidays } from '@/lib/holidays';
import { runSave } from '@/lib/run-save';

import {
  useOnboardingSetup,
  usePersonOnboarding,
  useSavePersonTask,
  useSaveTemplateTask,
  useSaveTypes,
} from './api';
import { LinkCard } from './note';
import { badRow, tidy, useRows } from './row-list';

/** What an item can already have when it is edited. */
interface Current {
  id: string;
  title: string;
  typeId: string;
  note: string | null;
  builtin: 'TEAM' | null;
  dueOn?: string;
  dueDays?: number;
}

/**
 * "Add task" and "Edit task" (`otask`, onboarding.js). The id is a person or a template
 * (`tpl-…`), then the task: `person|task`.
 */
export default function TaskDialog({
  params,
  onClose,
}: DialogRouteProps): React.JSX.Element | null {
  const [where = '', taskId] = (params.get('id') ?? '').split('|');
  const templateId = where.startsWith('tpl-') ? where.slice(4) : null;
  const { data: setup } = useOnboardingSetup();
  const person = usePersonOnboarding(templateId ? null : where);
  const template = setup?.templates.find((x) => x.id === templateId);
  const board = person.data?.board;
  if (!setup || (templateId ? !template : !board)) return null;
  const task: Current | undefined = taskId
    ? template
      ? template.tasks.find((x) => x.id === taskId)
      : board?.tasks.find((x) => x.id === taskId && x.state !== 'DONE')
    : undefined;
  if (taskId && !task) return null;

  return (
    <TaskForm
      setup={setup}
      templateId={templateId}
      userId={where}
      name={template?.name ?? board?.person.fullName ?? ''}
      task={task}
      onClose={onClose}
    />
  );
}

function TaskForm({
  setup,
  templateId,
  userId,
  name,
  task: k,
  onClose,
}: {
  setup: OnboardingSetup;
  templateId: string | null;
  userId: string;
  name: string;
  task: Current | undefined;
  onClose: () => void;
}): React.JSX.Element {
  const today = useToday();
  const holidays = useHolidays(today, addDays(today, 31));
  const toast = useToast();
  const saveTask = useSavePersonTask(userId, k?.id ?? null);
  const saveTemplate = useSaveTemplateTask(templateId ?? '', k?.id ?? null);
  const reads = (list: TaskType[]) => list.find((x) => x.kind === 'READ') ?? list[0];

  const [typeId, setTypeId] = useState(k?.typeId ?? reads(setup.types)?.id ?? '');
  const [title, setTitle] = useState(k?.title ?? '');
  const [note, setNote] = useState(k?.note ?? '');
  const [days, setDays] = useState(String(k?.dueDays ?? 0));
  const [picked, setPicked] = useState(k?.dueOn ?? '');
  const [errors, setErrors] = useState<Partial<Record<'title' | 'note' | 'due' | 'type', string>>>(
    {},
  );
  const [types, setTypes] = useState(false);
  const typesLink = useRef<HTMLButtonElement>(null);
  const wasTypes = useRef(false);
  useEffect(() => {
    if (wasTypes.current && !types) typesLink.current?.focus();
    wasTypes.current = types;
  }, [types]);

  const type = setup.types.find((x) => x.id === typeId) ?? reads(setup.types);
  const needs = type?.kind === 'READ';
  const links = [...new Set(linksIn(note))];
  // The next working day, until HR picks one.
  let day = today;
  while (isOff(day, holidays)) day = addDays(day, 1);
  const due = picked || day;
  const pending = saveTask.isPending || saveTemplate.isPending;

  if (types)
    return (
      <TypesForm
        name={name}
        types={setup.types}
        onClose={onClose}
        onBack={() => {
          setTypes(false);
        }}
      />
    );

  const submit = () => {
    const next: typeof errors = {};
    const n = Number(days);
    if (!title.trim()) next.title = MESSAGES.required;
    if (needs && !k?.builtin && !links.length) next.note = 'Add a link here.';
    if (templateId && (days === '' || !Number.isInteger(n) || n < 0 || n > 365))
      next.due = days === '' ? MESSAGES.required : 'Enter a whole number from 0 to 365.';
    setErrors(next);
    if (Object.keys(next).length || !type) return;

    const body = { title: tidy(title), typeId: type.id, note: note.trim() || null };
    const done = {
      onSuccess: () => {
        onClose();
        toast(k ? 'Task saved' : 'Task added');
      },
      onError: (cause: unknown) => {
        const e = cause instanceof ApiError ? cause : null;
        const found = {
          title: e?.fieldError('title'),
          note: e?.fieldError('note'),
          type: e?.fieldError('typeId'),
          due: e?.fieldError('dueOn') ?? e?.fieldError('dueDays'),
        };
        setErrors(found);
        if (!Object.values(found).some(Boolean)) toast(errorText(cause));
      },
    };
    if (templateId) runSave(saveTemplate, { ...body, dueDays: n }, done);
    else runSave(saveTask, { ...body, dueOn: due }, done);
  };

  return (
    <Dialog
      key="task"
      title={k ? 'Edit task' : 'Add task'}
      sub={name}
      onClose={onClose}
      onSubmit={submit}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button cls="pri" type="submit" disabled={pending}>
            {k ? 'Save task' : 'Add task'}
          </Button>
        </>
      }
    >
      <div className="form">
        <div className="typef">
          <Field label="Type" error={errors.type}>
            <Select
              options={setup.types.map((x) => ({ value: x.id, label: x.name }))}
              value={type?.id ?? ''}
              onChange={(v) => {
                setTypeId(v);
                setErrors({});
              }}
            />
          </Field>
          <button
            type="button"
            className="link"
            ref={typesLink}
            onClick={() => {
              setTypes(true);
            }}
          >
            Edit types
          </button>
        </div>
        {templateId ? (
          <Field label="Due after joining" unit error={errors.due}>
            <UnitInput
              required
              min={0}
              max={365}
              step={1}
              inputMode="numeric"
              value={days}
              onChange={(e) => {
                setDays(e.currentTarget.value);
                setErrors((x) => ({ ...x, due: undefined }));
              }}
            />
          </Field>
        ) : (
          <Field label="Due date" error={errors.due}>
            <DatePicker required value={due} onChange={setPicked} />
          </Field>
        )}
        <Field label={needs ? 'Document name' : 'Task'} full error={errors.title}>
          <Input
            required
            maxLength={100}
            placeholder={needs ? 'e.g. Attendance Policy' : 'e.g. Meet the client team'}
            value={title}
            onChange={(e) => {
              setTitle(e.currentTarget.value);
              setErrors((x) => ({ ...x, title: undefined }));
            }}
          />
        </Field>
        <Field label="Instructions" optional={!needs} full error={errors.note}>
          <Textarea
            maxLength={1000}
            rows={4}
            placeholder={
              needs ? 'Write what to read, and paste the links here' : 'What the person should know'
            }
            value={note}
            onChange={(e) => {
              setNote(e.currentTarget.value);
              setErrors((x) => ({ ...x, note: undefined }));
            }}
          />
        </Field>
        {/* The links HR pasted, with their titles, as the employee sees them. */}
        <div className="full lprev" aria-live="polite" hidden={!links.length}>
          {links.map((l) => (
            <LinkCard key={l} link={l} />
          ))}
        </div>
      </div>
    </Dialog>
  );
}

const DOES: { value: TaskKind; label: string }[] = [
  { value: 'TODO', label: 'Marks it done' },
  { value: 'READ', label: 'Reads a document' },
];

/** "Task types" inside the same window, so nothing HR filled in is lost (`typesView`). */
function TypesForm({
  name,
  types,
  onBack,
  onClose,
}: {
  name: string;
  types: TaskType[];
  onBack: () => void;
  onClose: () => void;
}): React.JSX.Element {
  const toast = useToast();
  const save = useSaveTypes();
  const rows = useRows<{ id: string | null; name: string; kind: TaskKind; uses: number }>(types);
  const [bad, setBad] = useState<{ key: number | null; text: string } | null>(null);
  const [focus, setFocus] = useState<number | null>(null);
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (focus === null) return;
    list.current?.querySelector<HTMLElement>(`[data-row="${String(focus)}"] input`)?.focus();
  }, [focus]);

  const submit = () => {
    const wrong = badRow(rows.rows, (x) => x.name);
    if (!rows.rows.length || wrong) {
      setBad({
        key: wrong?.key ?? null,
        text: !wrong
          ? 'Keep at least one type.'
          : wrong.why === 'empty'
            ? 'Enter a name for this type.'
            : 'There is already a type with this name.',
      });
      setFocus(wrong?.key ?? null);
      return;
    }
    runSave(
      save,
      { types: rows.rows.map((x) => ({ id: x.id, name: tidy(x.name), kind: x.kind })) },
      {
        onSuccess: () => {
          onBack();
          toast('Task types saved');
        },
        onError: (cause) => {
          setBad({ key: null, text: errorText(cause) });
        },
      },
    );
  };

  return (
    <Dialog
      key="types"
      title="Task types"
      sub={name}
      onClose={onClose}
      onSubmit={submit}
      footer={
        <>
          <Button onClick={onBack}>Back</Button>
          <Button cls="pri" type="submit" disabled={save.isPending}>
            Save types
          </Button>
        </>
      }
    >
      <div className="ttypes">
        <div className="tthead" aria-hidden="true">
          <span>Type name</span>
          <span>What the employee does</span>
        </div>
        <div data-ttlist="" ref={list}>
          {rows.rows.map((x) => (
            <div className="ttrow" key={x.key} data-row={x.key}>
              <input
                className="inp"
                value={x.name}
                placeholder="e.g. Watch a video"
                maxLength={40}
                aria-label="Type name"
                aria-invalid={bad?.key === x.key || undefined}
                onChange={(e) => {
                  rows.set(x.key, { name: e.currentTarget.value });
                  if (bad) setBad(null);
                }}
              />
              <Select
                label="What the employee does"
                options={DOES}
                value={x.kind}
                disabled={x.uses > 0}
                onChange={(v) => {
                  rows.set(x.key, { kind: v as TaskKind });
                }}
              />
              <button
                type="button"
                className="iconbtn"
                aria-label={`Remove ${x.name || 'the new type'}`}
                disabled={x.uses > 0}
                onClick={() => {
                  rows.remove(x.key);
                }}
              >
                <Icon name="del" size={16} />
              </button>
              {x.uses ? (
                <small>
                  Used by {x.uses} {x.uses === 1 ? 'task' : 'tasks'}. You can only rename it.
                </small>
              ) : null}
            </div>
          ))}
        </div>
        <Button
          icon="plus"
          onClick={() => {
            setFocus(rows.add({ id: null, name: '', kind: 'TODO', uses: 0 }));
          }}
        >
          Add type
        </Button>
        <span className="err" role="alert">
          {bad?.text}
        </span>
      </div>
    </Dialog>
  );
}
