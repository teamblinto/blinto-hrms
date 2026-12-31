import { usedFor } from '@repo/domain';
import type { HrChecklist, HrPhase, OnboardingSetup } from '@repo/types';
import { useEffect, useRef, useState } from 'react';

import type { DialogRouteProps } from '@/app/dialog-url';
import { Button } from '@/design/button';
import { Dialog } from '@/design/dialog';
import { Field } from '@/design/field';
import { Icon } from '@/design/icons';
import { MESSAGES } from '@/design/messages';
import { Select } from '@/design/select';
import { useToast } from '@/design/toast-context';
import { ApiError, errorText } from '@/lib/api-client';
import { runSave } from '@/lib/run-save';

import { useOnboardingSetup, useSaveHrList } from './api';
import { type Job, type JobErrors, JobFields } from './job-fields';
import { badRow, tidy, useRows } from './row-list';
import { HR_WHEN } from './text';

interface Item {
  id: string | null;
  title: string;
  phase: HrPhase;
}
const EMPTY: Item = { id: null, title: '', phase: 0 };
const WHEN = HR_WHEN.map((label, i) => ({ value: String(i), label }));
const itemsOf = (l: HrChecklist, keep: boolean): Item[] =>
  [...l.items]
    .sort((a, b) => a.phase - b.phase)
    .map((x) => ({ id: keep ? x.id : null, title: x.title, phase: x.phase }));

/** "New HR checklist" and "Edit HR checklist" (`hrlist`, hrlist.js). */
export default function HrListDialog({
  params,
  onClose,
}: DialogRouteProps): React.JSX.Element | null {
  const id = params.get('id');
  const { data: setup } = useOnboardingSetup();
  const l = setup?.checklists.find((x) => x.id === id);
  if (!setup || (id && !l)) return null;

  return <HrListForm setup={setup} l={l} onClose={onClose} />;
}

function HrListForm({
  setup,
  l,
  onClose,
}: {
  setup: OnboardingSetup;
  l: HrChecklist | undefined;
  onClose: () => void;
}): React.JSX.Element {
  const toast = useToast();
  const save = useSaveHrList(l?.id ?? null);
  const general = setup.checklists.find((x) => x.general);
  const base = l?.general ?? false;
  const [job, setJob] = useState<Job>({
    name: l?.name ?? '',
    departmentId: l?.departmentId ?? '',
    jobTitle: l?.jobTitle ?? '',
  });
  const [errors, setErrors] = useState<JobErrors>({});
  const [copy, setCopy] = useState(general?.id ?? '');
  const items = useRows<Item>(l ? itemsOf(l, true) : general ? itemsOf(general, false) : [EMPTY]);
  const [bad, setBad] = useState<{ key: number | null; text: string } | null>(null);
  const list = useRef<HTMLDivElement>(null);
  const [focus, setFocus] = useState<number | null>(null);

  useEffect(() => {
    if (focus === null) return;
    list.current?.querySelector<HTMLElement>(`[data-row="${String(focus)}"] input`)?.focus();
  }, [focus]);

  const submit = () => {
    if (!base) {
      const next: JobErrors = {};
      if (!job.name.trim()) next.name = MESSAGES.required;
      if (!job.departmentId && !job.jobTitle.trim())
        next.jobTitle = 'Choose a department or enter a job title.';
      setErrors(next);
      if (Object.keys(next).length) return;
    }
    const wrong = badRow(items.rows, (x) => x.title);
    if (!items.rows.length || wrong) {
      setBad({
        key: wrong?.key ?? null,
        text: !wrong
          ? 'Keep at least one item.'
          : wrong.why === 'empty'
            ? 'Enter what HR does, or remove this item.'
            : 'This item is already in the list.',
      });
      setFocus(wrong?.key ?? null);
      return;
    }
    setBad(null);
    runSave(
      save,
      {
        name: base && l ? l.name : tidy(job.name),
        departmentId: base ? null : job.departmentId || null,
        jobTitle: base ? null : tidy(job.jobTitle) || null,
        items: items.rows.map((x) => ({ id: x.id, title: tidy(x.title), phase: x.phase })),
      },
      {
        onSuccess: () => {
          onClose();
          toast(l ? 'HR checklist saved' : 'HR checklist created');
        },
        onError: (cause) => {
          const e = cause instanceof ApiError ? cause : null;
          const next: JobErrors = {
            name: e?.fieldError('name'),
            departmentId: e?.fieldError('departmentId'),
            jobTitle: e?.fieldError('jobTitle'),
          };
          setErrors(next);
          if (!Object.values(next).some(Boolean)) toast(errorText(cause));
        },
      },
    );
  };

  return (
    <Dialog
      title={l ? 'Edit HR checklist' : 'New HR checklist'}
      {...(base && l ? { sub: `${l.name}. ${usedFor(l, setup.checklists.length)}` } : {})}
      onClose={onClose}
      onSubmit={submit}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button cls="pri" type="submit" disabled={save.isPending}>
            {l ? 'Save list' : 'Create checklist'}
          </Button>
        </>
      }
    >
      <div className="stack" style={{ gap: 20 }}>
        {base ? null : (
          <div className="form">
            <JobFields
              setup={setup}
              value={job}
              errors={errors}
              nameLabel="Checklist name"
              namePlaceholder="e.g. Developer onboarding"
              jobPlaceholder="e.g. Frontend Developer"
              onChange={(v, field) => {
                setJob(v);
                setErrors((x) => ({ ...x, [field]: undefined, jobTitle: undefined }));
              }}
            />
            {l ? null : (
              <Field label="Copy items from" full>
                <Select
                  options={[
                    ...setup.checklists.map((x) => ({ value: x.id, label: x.name })),
                    { value: 'none', label: 'Start empty' },
                  ]}
                  value={copy}
                  onChange={(v) => {
                    setCopy(v);
                    const from = setup.checklists.find((x) => x.id === v);
                    items.reset(from ? itemsOf(from, false) : [EMPTY]);
                    setBad(null);
                  }}
                />
              </Field>
            )}
          </div>
        )}
        <div className="ttypes hrl">
          <div className="tthead" aria-hidden="true">
            <span>What HR does</span>
            <span>When</span>
          </div>
          <div data-ttlist="" ref={list}>
            {items.rows.map((x) => (
              <div className="ttrow" key={x.key} data-row={x.key}>
                <input
                  className="inp"
                  value={x.title}
                  placeholder="e.g. Prepare the ID card"
                  maxLength={80}
                  aria-label="What HR does"
                  aria-invalid={bad?.key === x.key || undefined}
                  onChange={(e) => {
                    items.set(x.key, { title: e.currentTarget.value });
                    if (bad) setBad(null);
                  }}
                />
                <Select
                  label="When"
                  options={WHEN}
                  value={String(x.phase)}
                  onChange={(v) => {
                    items.set(x.key, { phase: Number(v) as HrPhase });
                  }}
                />
                <button
                  type="button"
                  className="iconbtn"
                  aria-label={`Remove ${x.title || 'the new item'}`}
                  onClick={() => {
                    items.remove(x.key);
                  }}
                >
                  <Icon name="del" size={16} />
                </button>
              </div>
            ))}
          </div>
          <Button
            icon="plus"
            onClick={() => {
              setFocus(items.add(EMPTY));
            }}
          >
            Add item
          </Button>
          <span className="err" role="alert">
            {bad?.text}
          </span>
          <p className="small">
            Checklists still in progress are updated too. Items already ticked stay ticked.
          </p>
        </div>
      </div>
    </Dialog>
  );
}
