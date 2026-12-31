import {
  categoryWho,
  categorySummary,
  dayLabel,
  EMPLOYMENT_NAME,
  fmt,
  typeLabel,
} from '@repo/domain';
import {
  EMPLOYMENT_TYPES,
  type EmploymentType,
  type LeaveCategory,
  type LeaveCategoryView,
} from '@repo/types';
import { useState } from 'react';

import type { DialogRouteProps } from '@/app/dialog-url';
import { Button } from '@/design/button';
import { Checkbox } from '@/design/checkbox';
import { useConfirm } from '@/design/confirm-context';
import { Dialog } from '@/design/dialog';
import { Field, Input, UnitInput } from '@/design/field';
import { MESSAGES } from '@/design/messages';
import { Radio } from '@/design/radio';
import { Select } from '@/design/select';
import { useToast } from '@/design/toast-context';
import { ApiError } from '@/lib/api-client';
import { useToday } from '@/lib/clock';

import { useLeaveRules, useSaveCategory } from './api';
import { readStart, STARTS_NOW, startText } from './start';
import { StartField } from './start-field';

const PER = [
  { value: 'YEAR', label: 'Every year' },
  { value: 'EVENT', label: 'Each time it is needed' },
];
const COUNT = [
  { value: 'WORK', label: 'Working days' },
  { value: 'ALL', label: 'Every calendar day' },
];
type Values = Omit<LeaveCategory, 'code' | 'core' | 'active'>;

/** What changes, in words (`submitCat`, entitle.js). */
function differences(c: LeaveCategoryView, n: Values): string[] {
  const label = (l: typeof PER, v: string) =>
    (v === 'EVENT' ? 'each time' : (l.find((x) => x.value === v)?.label ?? v)).toLowerCase();
  const lines: [string, string, string][] = [
    ['Name', c.name, n.name],
    ['Days', dayLabel(c.days), dayLabel(n.days)],
    ['Days are given', label(PER, c.per), label(PER, n.per)],
    ['Days counted', label(COUNT, c.count), label(COUNT, n.count)],
    [
      'Who can use it',
      categoryWho({ ...c, monthsOfService: 0 }, c.people),
      categoryWho({ ...n, monthsOfService: 0 }, c.people),
    ],
    [
      'Service needed',
      `${String(c.monthsOfService)} months`,
      `${String(n.monthsOfService)} months`,
    ],
  ];

  return lines.filter(([, a, b]) => a !== b).map(([what, a, b]) => `${what}: ${a} to ${b}`);
}

function CategoryForm({
  c,
  onClose,
}: {
  c: LeaveCategoryView | null;
  onClose: () => void;
}): React.JSX.Element {
  const today = useToday();
  const toast = useToast();
  const confirm = useConfirm();
  const save = useSaveCategory();
  const core = c?.core ?? false;
  const [name, setName] = useState(c?.name ?? '');
  const [days, setDays] = useState(c ? String(c.days) : '');
  const [per, setPer] = useState<string>(c?.per ?? 'YEAR');
  const [count, setCount] = useState<string>(c?.count ?? 'WORK');
  const [assigned, setAssigned] = useState(c?.assignedOnly ?? false);
  const [types, setTypes] = useState<EmploymentType[]>(c?.employmentTypes ?? ['FULL_TIME']);
  const [months, setMonths] = useState(String(c?.monthsOfService ?? 0));
  const [start, setStart] = useState(STARTS_NOW);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const clear = (key: string) => {
    setErrors((x) => ({ ...x, [key]: '' }));
  };

  const onSubmit = async () => {
    const next: Values = {
      name: name
        .replace(/\s+/g, ' ')
        .replace(/ leave$/i, '')
        .trim(),
      days: Number(days),
      per: per as Values['per'],
      count: count as Values['count'],
      employmentTypes: EMPLOYMENT_TYPES.filter((t) => types.includes(t)),
      monthsOfService: assigned ? 0 : Number(months),
      assignedOnly: assigned,
    };
    const { startsOn, error } = readStart(start, today);
    const bad: Record<string, string> = {};
    if (!next.name) bad.name = MESSAGES.required;
    if (!(next.days > 0 && next.days <= 365) || next.days % 0.5)
      bad.days = 'Enter 0.5 to 365, in half day steps.';
    if (
      !months.trim() ||
      !Number.isInteger(next.monthsOfService) ||
      next.monthsOfService < 0 ||
      next.monthsOfService > 120
    )
      bad.monthsOfService = 'Enter a whole number from 0 to 120.';
    if (!assigned && !next.employmentTypes.length)
      bad.employmentTypes = 'Choose at least one employment type.';
    if (error) bad.startsOn = error;
    const diff = c ? differences(c, next) : [];
    if (c && !diff.length && !Object.keys(bad).length) bad.days = 'Nothing has changed yet.';
    setErrors(bad);
    if (Object.keys(bad).length) return;

    const word = typeLabel(c?.name ?? next.name);
    const said = c
      ? `${word}. ${diff.join('. ')}`
      : `New category: ${word.toLowerCase()}, ${categorySummary(next)}`;
    const yes = await confirm({
      title: c ? `Change ${word.toLowerCase()}?` : 'Add leave category?',
      text: `${said}. ${startText(startsOn)} ${startsOn ? '' : 'Balances update for everyone it applies to. '}They get an Inbox message.`,
      yes: c ? 'Save change' : 'Add category',
      cls: 'pri',
    });
    if (!yes) return;
    try {
      await save.mutateAsync({ code: c?.code ?? null, ...next, startsOn });
      toast(
        startsOn ? `Scheduled for ${fmt(startsOn)}` : c ? 'Leave category saved' : `${word} added`,
      );
      onClose();
    } catch (cause) {
      if (cause instanceof ApiError && cause.details)
        setErrors(
          Object.fromEntries(Object.entries(cause.details).map(([k, v]) => [k, v[0] ?? ''])),
        );
      else toast(cause instanceof Error ? cause.message : String(cause));
    }
  };

  return (
    <Dialog
      title={c ? `Edit ${typeLabel(c.name).toLowerCase()}` : 'Add leave category'}
      sub={core ? 'Applies to full time employees.' : undefined}
      onClose={onClose}
      onSubmit={() => void onSubmit()}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button cls="pri" type="submit" disabled={save.isPending}>
            Review change
          </Button>
        </>
      }
    >
      <div className="form">
        <Field label="Name" error={errors.name}>
          <Input
            required
            maxLength={30}
            placeholder="e.g. Study"
            readOnly={core}
            value={name}
            onChange={(e) => {
              setName(e.currentTarget.value);
              clear('name');
            }}
          />
        </Field>
        <Field label="Allocated days" unit error={errors.days}>
          <UnitInput
            required
            min={0}
            max={365}
            step={0.5}
            inputMode="decimal"
            value={days}
            onChange={(e) => {
              setDays(e.currentTarget.value);
              clear('days');
            }}
          />
        </Field>
        {core ? null : (
          <>
            <Field label="Days are given">
              <Select options={PER} value={per} onChange={setPer} />
            </Field>
            <Field label="Days counted">
              <Select options={COUNT} value={count} onChange={setCount} />
            </Field>
            <fieldset className="field full">
              <legend>Who can use it</legend>
              <div className="radios">
                <Radio
                  name="cwho"
                  checked={!assigned}
                  onChange={() => {
                    setAssigned(false);
                  }}
                >
                  Everyone who is eligible
                </Radio>
                <Radio
                  name="cwho"
                  checked={assigned}
                  onChange={() => {
                    setAssigned(true);
                  }}
                >
                  Only people HR adds
                </Radio>
              </div>
            </fieldset>
          </>
        )}
        {core || assigned ? null : (
          <fieldset className="field full">
            <legend>Eligible employment types</legend>
            <div className="radios">
              {EMPLOYMENT_TYPES.map((t) => (
                <Checkbox
                  key={t}
                  checked={types.includes(t)}
                  onChange={(e) => {
                    const on = e.currentTarget.checked;
                    setTypes((l) => (on ? [...l, t] : l.filter((x) => x !== t)));
                    clear('employmentTypes');
                  }}
                >
                  {EMPLOYMENT_NAME[t]}
                </Checkbox>
              ))}
            </div>
            <span className="err" role="alert">
              {errors.employmentTypes}
            </span>
          </fieldset>
        )}
        {assigned ? null : (
          <Field
            label="Months of service needed"
            error={errors.monthsOfService}
            help="0 means from the first day."
          >
            <Input
              type="number"
              required
              min={0}
              max={120}
              step={1}
              inputMode="numeric"
              value={months}
              onChange={(e) => {
                setMonths(e.currentTarget.value);
                clear('monthsOfService');
              }}
            />
          </Field>
        )}
        <StartField
          value={start}
          error={errors.startsOn}
          onChange={(v) => {
            setStart(v);
            clear('startsOn');
          }}
        />
      </div>
    </Dialog>
  );
}

/** Adds (no `?id=`) or edits a leave category (`cat`, entitle.js). */
export default function CategoryDialog({
  params,
  onClose,
}: DialogRouteProps): React.JSX.Element | null {
  const view = useLeaveRules().data;
  const code = params.get('id');
  const c = view?.categories.find((x) => x.code === code);
  if (!view?.canEdit || (code && !c)) return null;

  return <CategoryForm c={c ?? null} onClose={onClose} />;
}
