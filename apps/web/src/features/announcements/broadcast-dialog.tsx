import { type FormEvent, useState } from 'react';

import boldIcon from '@/assets/icons/bold.svg';
import clockIcon from '@/assets/icons/clock.svg';
import imageIcon from '@/assets/icons/image.svg';
import italicIcon from '@/assets/icons/italic.svg';
import linkIcon from '@/assets/icons/link.svg';
import listIcon from '@/assets/icons/list.svg';
import megaphoneBlue from '@/assets/icons/megaphone-blue.svg';
import sendIcon from '@/assets/icons/send.svg';
import { Button, IconButton } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Icon } from '@/components/ui/icon';
import { Input, Select, Textarea, Toggle } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';
import { ANNOUNCEMENT_CATEGORY_OPTIONS } from '@/data/fixtures';
import { useCreateAnnouncement, useDepartments, useUpdateAnnouncement } from '@/data/queries';
import type { Announcement } from '@/data/types';
import { ApiError } from '@/lib/api-client';

export interface BroadcastDialogProps {
  open: boolean;
  onClose: () => void;
  /**
   * Supplied when editing rather than composing. The caller mounts this dialog fresh each
   * time, so the fields below can initialise straight from it.
   */
  announcement?: Announcement | null;
}

/**
 * The rich-text controls in the Figma frame are presentational — wiring a real
 * editor would pull in a dependency the design does not call for, so they are
 * rendered as a disabled-looking toolbar over a plain textarea.
 */
const TOOLBAR = [
  { icon: boldIcon, label: 'Bold' },
  { icon: italicIcon, label: 'Italic' },
  { icon: listIcon, label: 'Bulleted list' },
  { icon: linkIcon, label: 'Insert link' },
  { icon: imageIcon, label: 'Insert image' },
];

/** `YYYY-MM-DDTHH:MM` in local time, which is what a `datetime-local` input expects. */
function toLocalInput(iso: string): string {
  const value = new Date(iso);
  const pad = (part: number): string => String(part).padStart(2, '0');

  return `${String(value.getFullYear())}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}T${pad(value.getHours())}:${pad(value.getMinutes())}`;
}

export function BroadcastDialog({
  announcement = null,
  onClose,
  open,
}: BroadcastDialogProps): React.JSX.Element {
  const departments = useDepartments();
  const createAnnouncement = useCreateAnnouncement();
  const updateAnnouncement = useUpdateAnnouncement();

  const editing = announcement !== null;
  // Only a release still in the future can be rescheduled; one already out is simply live.
  const wasScheduled = announcement?.status === 'scheduled';

  const [title, setTitle] = useState(announcement?.subject ?? '');
  const [category, setCategory] = useState(announcement?.category ?? 'GENERAL');
  const [audience, setAudience] = useState('all');
  const [content, setContent] = useState(announcement?.body ?? '');
  const [scheduled, setScheduled] = useState(wasScheduled);
  const [scheduledAt, setScheduledAt] = useState(
    wasScheduled && announcement?.publishedAt ? toLocalInput(announcement.publishedAt) : '',
  );
  const [effectiveFrom, setEffectiveFrom] = useState(announcement?.effectiveFrom ?? '');
  const [effectiveUntil, setEffectiveUntil] = useState(announcement?.effectiveUntil ?? '');
  const [error, setError] = useState<string | null>(null);

  // Real departments, so the audience cannot name one that does not exist.
  const audienceOptions = [
    { label: 'All Employees', value: 'all' },
    ...(departments.data ?? []).map((option) => ({ label: option.name, value: option.id })),
  ];

  const saving = createAnnouncement.isPending || updateAnnouncement.isPending;

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setError(null);

    const body = {
      title,
      body: content,
      category: category as 'GENERAL' | 'POLICY' | 'EVENT' | 'URGENT',
      ...(audience === 'all'
        ? { audienceScope: 'ALL' as const }
        : { audienceScope: 'DEPARTMENT' as const, departmentId: audience }),
      // A scheduled release sends the chosen instant; otherwise it goes out now. The
      // server derives Draft/Scheduled/Live from this one field.
      ...(scheduled && scheduledAt
        ? { publishAt: new Date(scheduledAt).toISOString() }
        : { publishNow: true }),
      // Empty means "the day it goes out". On an edit that has to be said as null, or a
      // cleared field would leave the old date in place.
      effectiveFrom: effectiveFrom || (editing ? null : undefined),
      effectiveUntil: effectiveUntil || (editing ? null : undefined),
    };

    try {
      if (editing && announcement) {
        await updateAnnouncement.mutateAsync({ id: announcement.id, body });
      } else {
        await createAnnouncement.mutateAsync(body);
      }

      onClose();
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.message : 'Could not send the announcement.');
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={editing ? 'Edit Announcement' : 'Broadcast Announcement'}
      description={
        editing
          ? 'Changes replace what employees see.'
          : 'Reach your workforce instantly with priority updates.'
      }
      size="lg"
      icon={
        <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-brand-50">
          <Icon src={megaphoneBlue} size={20} />
        </span>
      }
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {editing ? 'Cancel' : 'Discard Draft'}
          </Button>
          <Button
            type="submit"
            form="broadcast-form"
            disabled={saving}
            leadingIcon={<Icon src={sendIcon} size={16} className="brightness-0 invert" />}
          >
            {saving
              ? 'Saving…'
              : editing
                ? 'Save Changes'
                : scheduled
                  ? 'Schedule'
                  : 'Broadcast Now'}
          </Button>
        </>
      }
    >
      <form
        id="broadcast-form"
        onSubmit={(event) => void handleSubmit(event)}
        className="flex flex-col gap-5"
      >
        {error ? (
          <p role="alert" className="rounded-lg bg-danger-50 px-4 py-3 text-base text-danger-700">
            {error}
          </p>
        ) : null}

        <Field label="Announcement Title">
          {(props) => (
            <Input
              {...props}
              required
              placeholder="e.g., Annual Strategy Keynote - Q4 2024"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
            />
          )}
        </Field>

        <div className="grid gap-5 sm:grid-cols-2">
          <Field label="Category">
            {(props) => (
              <Select
                {...props}
                options={ANNOUNCEMENT_CATEGORY_OPTIONS}
                value={category}
                onChange={(event) => setCategory(event.target.value)}
              />
            )}
          </Field>
          <Field label="Target Audience">
            {(props) => (
              <Select
                {...props}
                options={audienceOptions}
                value={audience}
                onChange={(event) => setAudience(event.target.value)}
              />
            )}
          </Field>
        </div>

        <Field label="Content">
          {(props) => (
            <div className="overflow-hidden rounded-lg border border-line-400">
              <div
                role="toolbar"
                aria-label="Text formatting"
                className="flex items-center gap-1 border-b border-line-400 bg-surface-subtle px-2 py-1.5"
              >
                {TOOLBAR.map((tool) => (
                  <IconButton key={tool.label} label={tool.label} className="p-1.5">
                    <Icon src={tool.icon} size={14} />
                  </IconButton>
                ))}
              </div>
              <Textarea
                {...props}
                required
                rows={6}
                placeholder="Compose your message here..."
                value={content}
                onChange={(event) => setContent(event.target.value)}
                className="rounded-none border-0 focus:border-0"
              />
            </div>
          )}
        </Field>

        <fieldset className="flex flex-col gap-3">
          <legend className="text-base font-medium text-ink-800">
            Which days is it about? <span className="font-normal text-ink-400">(optional)</span>
          </legend>
          <p className="-mt-1 text-sm text-ink-400">
            Leave empty for news about the day it goes out. It shows on the dashboard until its last
            day has passed, then stays here under Past.
          </p>
          <div className="grid gap-5 sm:grid-cols-2">
            <Field label="From">
              {(props) => (
                <Input
                  {...props}
                  type="date"
                  value={effectiveFrom}
                  onChange={(event) => setEffectiveFrom(event.target.value)}
                />
              )}
            </Field>
            <Field label="Until">
              {(props) => (
                <Input
                  {...props}
                  type="date"
                  // The server refuses an end before the start; saying so here first.
                  min={effectiveFrom || undefined}
                  value={effectiveUntil}
                  onChange={(event) => setEffectiveUntil(event.target.value)}
                />
              )}
            </Field>
          </div>
        </fieldset>

        <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg bg-surface-subtle p-4">
          <div className="flex items-start gap-3">
            <Icon src={clockIcon} size={18} className="mt-0.5" />
            <div>
              <p className="text-base font-medium text-ink-800">Schedule for Later</p>
              <p className="text-sm text-ink-400">
                Pick a future date and time for automated release.
              </p>
            </div>
          </div>
          <Toggle checked={scheduled} onChange={setScheduled} label="Schedule for later" />
        </div>

        {scheduled ? (
          <Field label="Release at">
            {(props) => (
              <Input
                {...props}
                type="datetime-local"
                required
                // A release in the past would be indistinguishable from broadcasting now.
                min={new Date().toISOString().slice(0, 16)}
                value={scheduledAt}
                onChange={(event) => setScheduledAt(event.target.value)}
              />
            )}
          </Field>
        ) : null}
      </form>
    </Modal>
  );
}
