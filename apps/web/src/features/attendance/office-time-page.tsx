import {
  clock,
  fmt,
  officeTimeBase,
  officeTimeConfirmText,
  officeTimeDiff,
  type OfficeTimeDraft,
  officeTimePreview,
  officeTimeUnchanged,
  parseTime,
  shiftText,
  TIME_FIELDS,
  toMinutes,
  upcomingBanner,
  validateOfficeTime,
} from '@repo/domain';
import type { OfficeTime, OfficeTimeView } from '@repo/types';
import { useState } from 'react';

import { Button } from '@/design/button';
import { Card } from '@/design/card';
import { useConfirm } from '@/design/confirm-context';
import { DatePicker } from '@/design/date-picker';
import { Field, Input } from '@/design/field';
import { Icon } from '@/design/icons';
import { MESSAGES } from '@/design/messages';
import { Table } from '@/design/table';
import { TimePicker } from '@/design/time-picker';
import { useToast } from '@/design/toast-context';
import { ApiError, errorText } from '@/lib/api-client';
import { useToday } from '@/lib/clock';

import { useOfficeTime, useRemoveOfficeTimeChange, useSaveOfficeTime } from './api';
import { TeamHead } from './team-head';

type Key = (typeof TIME_FIELDS)[number][0];
type Values = Record<Key, string> & { startsOn: string };
type Errors = Partial<Record<Key | 'startsOn', string>>;

const isTimeField = (k: Key): boolean => TIME_FIELDS.find((f) => f[0] === k)?.[2] === 'time';

/** Form text → minutes or numbers; NaN when not filled in correctly (time.js:33-37). */
function readTime(v: Values): OfficeTimeDraft {
  const out = {} as OfficeTimeDraft;
  for (const [k, , type] of TIME_FIELDS) {
    const raw = v[k].trim();
    out[k] =
      type === 'time'
        ? parseTime(raw)
          ? toMinutes(parseTime(raw))
          : Number.NaN
        : raw === ''
          ? Number.NaN
          : Number(raw);
  }

  return out;
}

const initial = (cur: OfficeTime, startsOn: string): Values => {
  const v = { startsOn } as Values;
  for (const [k, , type] of TIME_FIELDS) v[k] = type === 'time' ? clock(cur[k]) : String(cur[k]);

  return v;
};

function OfficeTimeForm({
  view,
  today,
}: {
  view: OfficeTimeView;
  today: string;
}): React.JSX.Element {
  const up = view.upcoming;
  const cur = up ?? view.current;
  const [v, setV] = useState<Values>(() => initial(cur, up ? up.effectiveFrom : today));
  const [errors, setErrors] = useState<Errors>({});
  const save = useSaveOfficeTime();
  const remove = useRemoveOfficeTimeChange();
  const confirm = useConfirm();
  const toast = useToast();
  const t = readTime(v);

  const set = (k: Key | 'startsOn', value: string) => {
    setV((x) => ({ ...x, [k]: value }));
    setErrors((e) => ({ ...e, [k]: undefined }));
  };

  const submit = async () => {
    // Required and time format first (ui.js:136-149), then the save checks (time.js:47-52).
    const e: Errors = {};
    for (const [k] of TIME_FIELDS) {
      if (!v[k].trim()) e[k] = MESSAGES.required;
      else if (isTimeField(k) && !parseTime(v[k])) e[k] = MESSAGES.time;
    }
    if (!v.startsOn) e.startsOn = MESSAGES.required;
    if (Object.keys(e).length) return setErrors(e);
    const bad = validateOfficeTime({ ...t, startsOn: v.startsOn }, today);
    if (bad) return setErrors({ [bad.field]: bad.message });

    const base = officeTimeBase(view.current, up, v.startsOn, today);
    const diff = officeTimeDiff(base, t);
    if (officeTimeUnchanged(diff, v.startsOn, up, today)) return toast('Nothing has changed');
    const ok = await confirm({
      title: 'Save office time?',
      yes: 'Save',
      cls: 'pri',
      text: officeTimeConfirmText(diff, v.startsOn, today),
    });
    if (!ok) return;
    try {
      await save.mutateAsync({ ...t, startsOn: v.startsOn });
      toast(
        v.startsOn === today ? 'Office time saved' : `Office time starts on ${fmt(v.startsOn)}`,
      );
    } catch (err) {
      if (err instanceof ApiError && err.details) {
        setErrors(Object.fromEntries(Object.entries(err.details).map(([f, m]) => [f, m[0]])));
      } else toast(errorText(err));
    }
  };

  const onRemove = async () => {
    const ok = await confirm({
      title: 'Remove the new office time?',
      text: `Office time stays as it is now. ${shiftText(view.current)}`,
      yes: 'Remove change',
    });
    if (!ok) return;
    try {
      await remove.mutateAsync();
    } catch (err) {
      toast(errorText(err));
      return;
    }
    setV(initial(view.current, today));
    toast('New office time removed');
  };

  const field = (k: Key) => {
    const f = TIME_FIELDS.find((x) => x[0] === k);
    if (!f) return null;

    return (
      <Field key={k} label={f[1]} error={errors[k]}>
        {f[2] === 'time' ? (
          <TimePicker
            name={k}
            required
            def={clock(cur[k])}
            value={v[k]}
            onChange={(x) => {
              set(k, x);
            }}
          />
        ) : (
          <Input
            name={k}
            type="number"
            required
            min={0}
            step={1}
            inputMode="numeric"
            value={v[k]}
            onChange={(e) => {
              set(k, e.currentTarget.value);
            }}
          />
        )}
      </Field>
    );
  };

  return (
    <>
      {up ? (
        <div className="pform tup">
          <div className="call info">
            <Icon name="info" size={16} />
            <span>{upcomingBanner(up, view.current)}</span>
            <Button
              cls="sm"
              onClick={() => {
                void onRemove();
              }}
            >
              Remove change
            </Button>
          </div>
        </div>
      ) : null}
      <form
        className="stack pform"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <Card title="Office time">
          <div className="body form">
            {field('start')}
            {field('end')}
          </div>
        </Card>
        <Card title="Grace period">
          <div className="body form rform">
            {field('graceMinutes')}
            {field('latestArrival')}
            {field('monthlyLateLimit')}
            <div className="full call info">
              <Icon name="info" size={16} />
              <span aria-live="polite">{officeTimePreview(t, view.current)}</span>
            </div>
          </div>
        </Card>
        <Card title="Start date">
          <div className="body form">
            <Field label="New times start on" error={errors.startsOn}>
              <DatePicker
                name="startsOn"
                required
                min={today}
                value={v.startsOn}
                onChange={(d) => {
                  set('startsOn', d);
                }}
              />
            </Field>
          </div>
        </Card>
        <div className="actions-row">
          <Button cls="pri" type="submit" disabled={save.isPending}>
            Save office time
          </Button>
        </div>
      </form>
      {view.changes.length ? (
        <div className="pform rlog">
          <Card title="Changes">
            <Table
              columns={[
                { label: 'Setting' },
                { label: 'Before' },
                { label: 'After' },
                { label: 'Starts' },
                { label: 'Changed by' },
              ]}
              rows={view.changes.map((c) => ({
                key: c.id,
                cells: [c.setting, c.before, c.after, fmt(c.startsOn), c.changedByName],
              }))}
            />
          </Card>
        </div>
      ) : null}
    </>
  );
}

/** Team attendance, Office time tab (time.js:21-68). */
export default function OfficeTimePage(): React.JSX.Element {
  const today = useToday();
  const { data } = useOfficeTime();

  return (
    <>
      <TeamHead tab="time" />
      {data ? (
        // Re-seed the form when the pending change appears or goes away.
        <OfficeTimeForm
          key={`${data.upcoming?.effectiveFrom ?? ''}|${data.current.effectiveFrom}`}
          view={data}
          today={today}
        />
      ) : null}
    </>
  );
}
