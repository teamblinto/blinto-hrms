import { canManage, parseTime, toMinutes } from '@repo/domain';
import type { AnnouncementCategory } from '@repo/types';
import { useState } from 'react';

import type { DialogRouteProps } from '@/app/dialog-url';
import { Button } from '@/design/button';
import { DatePicker } from '@/design/date-picker';
import { Dialog } from '@/design/dialog';
import { Field, Input, Textarea } from '@/design/field';
import { Icon } from '@/design/icons';
import { MESSAGES } from '@/design/messages';
import { Select } from '@/design/select';
import { TimePicker } from '@/design/time-picker';
import { useToast } from '@/design/toast-context';
import { useActor } from '@/features/auth';
import { useDepartments } from '@/features/people';
import { ApiError } from '@/lib/api-client';
import { useToday } from '@/lib/clock';

import { useAnnounce } from './api';

const CATEGORIES: { value: AnnouncementCategory; label: string }[] = [
  { value: 'GENERAL', label: 'General announcement' },
  { value: 'POLICY', label: 'Policy' },
  { value: 'IT', label: 'IT' },
  { value: 'EVENT', label: 'Event' },
];

/** "Broadcast announcement" (screens.js), for HR, Admin and the Owner. */
export default function AnnouncementDialog({
  onClose,
}: DialogRouteProps): React.JSX.Element | null {
  const allowed = canManage(useActor());
  const today = useToday();
  const toast = useToast();
  const announce = useAnnounce();
  const departments = useDepartments().data ?? [];
  const [title, setTitle] = useState('');
  const [text, setText] = useState('');
  const [category, setCategory] = useState<string>('GENERAL');
  const [audience, setAudience] = useState('');
  const [later, setLater] = useState(false);
  const [date, setDate] = useState('');
  const [time, setTime] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  if (!allowed) return null;
  const clear = (key: string) => {
    setErrors((x) => ({ ...x, [key]: '' }));
  };

  const onSubmit = async () => {
    const bad: Record<string, string> = {};
    if (!title.trim()) bad.title = MESSAGES.required;
    if (!text.trim()) bad.text = MESSAGES.required;
    if (later && !date) bad.publishOn = MESSAGES.required;
    if (later && !parseTime(time)) bad.publishAt = time ? MESSAGES.time : MESSAGES.required;
    setErrors(bad);
    if (Object.keys(bad).length) return;
    try {
      await announce.mutateAsync({
        title: title.trim(),
        text: text.trim(),
        category: category as AnnouncementCategory,
        departmentId: audience || null,
        publishOn: later ? date : null,
        publishAt: later ? toMinutes(parseTime(time)) : null,
      });
      toast(later ? 'Announcement scheduled' : 'Announcement sent');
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
      title="Broadcast announcement"
      sub="Reach your workforce with an update."
      wide
      onClose={onClose}
      onSubmit={() => void onSubmit()}
      footer={
        <>
          <Button onClick={onClose}>Discard draft</Button>
          <Button cls="pri" type="submit" icon="send" disabled={announce.isPending}>
            Broadcast
          </Button>
        </>
      }
    >
      <div className="form">
        <Field label="Announcement title" full error={errors.title}>
          <Input
            required
            maxLength={120}
            placeholder="e.g. Office closed on Victory Day"
            value={title}
            onChange={(e) => {
              setTitle(e.currentTarget.value);
              clear('title');
            }}
          />
        </Field>
        <Field label="Category">
          <Select options={CATEGORIES} value={category} onChange={setCategory} />
        </Field>
        <Field label="Target audience" error={errors.departmentId}>
          <Select
            options={[
              { value: '', label: 'All employees' },
              ...departments.map((d) => ({ value: d.id, label: d.name })),
            ]}
            value={audience}
            onChange={setAudience}
          />
        </Field>
        <Field label="Content" full error={errors.text}>
          <Textarea
            required
            maxLength={2000}
            placeholder="Compose your message"
            value={text}
            onChange={(e) => {
              setText(e.currentTarget.value);
              clear('text');
            }}
          />
        </Field>
        <div className="full clock">
          <span className="tile">
            <Icon name="clock" />
          </span>
          <span>
            <b>Schedule for later</b>
            <span className="small">Pick a date and time for release.</span>
          </span>
          <button
            type="button"
            className="toggle r"
            role="switch"
            aria-checked={later}
            aria-label="Schedule for later"
            onClick={() => {
              setLater((x) => !x);
            }}
          />
        </div>
        {later ? (
          <div className="full form">
            <Field label="Release date" error={errors.publishOn}>
              <DatePicker
                required
                min={today}
                value={date}
                onChange={(x) => {
                  setDate(x);
                  clear('publishOn');
                }}
              />
            </Field>
            <Field label="Release time" error={errors.publishAt}>
              <TimePicker
                required
                value={time}
                onChange={(x) => {
                  setTime(x);
                  clear('publishAt');
                }}
              />
            </Field>
          </div>
        ) : null}
      </div>
    </Dialog>
  );
}
