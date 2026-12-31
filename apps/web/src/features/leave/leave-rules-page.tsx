import {
  diffRules,
  fmt,
  hasChanges,
  RULE_FIELDS,
  type RuleField,
  ruleLines,
  rulesConfirmText,
} from '@repo/domain';
import type { EmploymentType, LeaveRules, LeaveRulesView } from '@repo/types';
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';

import { Button } from '@/design/button';
import { Card } from '@/design/card';
import { useConfirm } from '@/design/confirm-context';
import { Field, Input, UnitInput } from '@/design/field';
import { Icon } from '@/design/icons';
import { MESSAGES } from '@/design/messages';
import { PageHead } from '@/design/page-head';
import { Table } from '@/design/table';
import { useToast } from '@/design/toast-context';
import { ApiError } from '@/lib/api-client';
import { useToday } from '@/lib/clock';

import { useLeaveRules, useSaveRules } from './api';
import { CategoriesCard, ScheduledCard } from './category-cards';
import { LeaveTabs } from './leave-tabs';
import { readStart, STARTS_NOW } from './start';
import { StartField } from './start-field';

type Group = RuleField['group'];
const GROUP_TYPE: Partial<Record<Group, EmploymentType>> = {
  Probation: 'PROBATION',
  Intern: 'INTERN',
};

const valuesOf = (rules: LeaveRules): Record<string, string> =>
  Object.fromEntries(RULE_FIELDS.map((f) => [f.key, String(f.get(rules))]));

/** Leave rules (rules.js:38-73). */
function RulesForm({ view }: { view: LeaveRulesView }): React.JSX.Element {
  const toast = useToast();
  const confirm = useConfirm();
  const save = useSaveRules();
  const [values, setValues] = useState(() => valuesOf(view.rules));
  const [notes, setNotes] = useState<string[]>(view.notes);
  const [start, setStart] = useState(STARTS_NOW);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const today = useToday();
  const edit = view.canEdit;

  const inputs = (g: Group) =>
    RULE_FIELDS.filter((f) => f.group === g).map((f) => (
      <Field key={f.key} label={f.label} unit error={errors[f.key]}>
        <UnitInput
          name={f.key}
          required
          min={0}
          max={365}
          step={f.step}
          inputMode="decimal"
          disabled={!edit}
          value={values[f.key] ?? ''}
          onChange={(e) => {
            const v = e.currentTarget.value;
            setValues((x) => ({ ...x, [f.key]: v }));
            setErrors((x) => ({ ...x, [f.key]: '' }));
          }}
        />
      </Field>
    ));
  const group = (g: Group, sub: string) => {
    const t = GROUP_TYPE[g];
    const n = t ? view.peopleCounts[t] : 0;
    return (
      <section className="card">
        <header>
          <div>
            <h2>{g}</h2>
            <p className="small">{sub}</p>
          </div>
          <div className="right">
            <span className="small">{n === 1 ? '1 person' : `${String(n)} people`}</span>
          </div>
        </header>
        <div className="body form rform">{inputs(g)}</div>
      </section>
    );
  };

  const onSubmit = async () => {
    const next = structuredClone(view.rules);
    const bad: Record<string, string> = {};
    for (const f of RULE_FIELDS) {
      const raw = values[f.key] ?? '';
      const n = Number(raw);
      if (!raw.trim()) bad[f.key] = MESSAGES.required;
      else if (!(n >= 0 && n <= 365) || n % f.step)
        bad[f.key] =
          f.step === 1
            ? 'Enter a whole number from 0 to 365.'
            : 'Enter 0 to 365, in half day steps.';
      else f.set(next, n);
    }
    const first = Object.keys(bad)[0];
    if (first) {
      setErrors(bad);
      document.querySelector<HTMLInputElement>(`input[name="${first}"]`)?.focus();
      return;
    }
    const diff = diffRules(view.rules, view.notes, next, notes);
    if (!hasChanges(diff)) {
      toast('Nothing has changed');
      return;
    }
    const { startsOn, error } = readStart(start, today);
    if (error) {
      setErrors({ startsOn: error });
      return;
    }
    const yes = await confirm({
      title: 'Save leave rules?',
      text: rulesConfirmText(diff, startsOn),
      yes: 'Save rules',
      cls: 'pri',
    });
    if (!yes) return;
    try {
      const saved = await save.mutateAsync({ rules: next, notes, startsOn });
      setValues(valuesOf(saved.rules));
      setNotes(saved.notes);
      setStart(STARTS_NOW);
      toast(startsOn ? `Leave rules change on ${fmt(startsOn)}` : 'Leave rules saved');
    } catch (cause) {
      if (cause instanceof ApiError && cause.details)
        setErrors(
          Object.fromEntries(Object.entries(cause.details).map(([k, v]) => [k, v[0] ?? ''])),
        );
      else toast(cause instanceof Error ? cause.message : String(cause));
    }
  };

  return (
    <form
      className="stack pform"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void onSubmit();
      }}
    >
      <div className="two rtwo">
        {group('Probation', 'Days in total for the whole period')}
        {group('Intern', 'Days in total for the whole period')}
      </div>
      <section className="card" id="rule-limits">
        <header>
          <div>
            <h2>Request limits</h2>
            <p className="small">
              Requests outside these limits get a warning. They are not blocked.
            </p>
          </div>
        </header>
        <div className="body form rform">{inputs('Limits')}</div>
      </section>
      <Card title="Leave approval">
        <div className="body sum pol">
          <ul style={{ maxWidth: 420 }}>
            <li>
              <span>First approval</span>
              <b>Line manager</b>
            </li>
            <li>
              <span>Final approval</span>
              <b>HR</b>
            </li>
          </ul>
        </div>
      </Card>
      <div id="rule-notes" className="stack">
        <Card title="Sick leave">
          <div className="body form">{inputs('Sick leave')}</div>
        </Card>
        <Card title="Good to know">
          <div className="body stack gtk">
            <div>
              <p className="lab">Written from the rules</p>
              <ul className="plist">
                {ruleLines({ sickCert: Number(values.sickCert) }, false, 'HR').map((x) => (
                  <li key={x}>{x}</li>
                ))}
              </ul>
            </div>
            <div>
              <p className="lab">Your notes</p>
              {notes.length ? (
                notes.map((x, i) => (
                  // Notes are edited in place; the index is their identity, as in the prototype.
                  <div className="nrow" key={i}>
                    <Field
                      label={`Note ${String(i + 1)}`}
                      error={i === 0 ? errors.notes : undefined}
                    >
                      <Input
                        value={x}
                        maxLength={160}
                        placeholder="Write a short note"
                        disabled={!edit}
                        onChange={(e) => {
                          const v = e.currentTarget.value;
                          setNotes((l) => l.map((y, j) => (j === i ? v : y)));
                        }}
                      />
                    </Field>
                    <button
                      type="button"
                      className="iconbtn sm"
                      aria-label={`Remove note ${String(i + 1)}`}
                      disabled={!edit}
                      onClick={() => {
                        setNotes((l) => l.filter((_, j) => j !== i));
                      }}
                    >
                      <Icon name="del" size={16} />
                    </button>
                  </div>
                ))
              ) : (
                <p className="small">No notes yet.</p>
              )}
              {notes.length < 10 && edit ? (
                <Button
                  cls="sm"
                  icon="plus"
                  onClick={() => {
                    setNotes((l) => [...l, '']);
                  }}
                >
                  Add note
                </Button>
              ) : null}
            </div>
          </div>
        </Card>
      </div>
      {edit ? (
        <Card title="When changes start">
          <div className="body form">
            <StartField
              value={start}
              error={errors.startsOn}
              onChange={(v) => {
                setStart(v);
                setErrors((x) => ({ ...x, startsOn: '' }));
              }}
            />
          </div>
        </Card>
      ) : null}
      {edit ? (
        <div className="actions-row">
          <Button cls="pri" type="submit" disabled={save.isPending}>
            Save rules
          </Button>
        </div>
      ) : null}
    </form>
  );
}

/** Leave management → Leave rules; `?at=cats|limits|notes` scrolls to that card. */
export default function LeaveRulesPage(): React.JSX.Element {
  const view = useLeaveRules().data;
  const [params] = useSearchParams();
  const at = params.get('at');

  useEffect(() => {
    if (view && at) document.getElementById(`rule-${at}`)?.scrollIntoView();
  }, [view, at]);

  return (
    <>
      <PageHead title="Leave management" right={<LeaveTabs current="rules" />} />
      {view ? (
        <>
          <div className="stack" id="rule-cats" style={{ marginBottom: 'var(--page-gap)' }}>
            <CategoriesCard view={view} />
          </div>
          <ScheduledCard view={view} />
          {/* A category change keeps what was typed below. */}
          <RulesForm key={JSON.stringify([view.rules, view.notes])} view={view} />
        </>
      ) : null}
      {view?.changes.length ? (
        <div className="pform rlog">
          <Card title="Changes">
            <Table
              columns={[
                { label: 'Rule' },
                { label: 'Before' },
                { label: 'After' },
                { label: 'Changed by' },
                { label: 'Date' },
              ]}
              rows={view.changes.map((l) => ({
                key: l.id,
                cells: [
                  l.rule,
                  { content: l.before, className: l.isNote ? 'wrap' : undefined },
                  { content: l.after, className: l.isNote ? 'wrap' : undefined },
                  l.changedByName,
                  fmt(l.date),
                ],
              }))}
            />
          </Card>
        </div>
      ) : null}
    </>
  );
}
