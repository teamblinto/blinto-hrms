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
import { ANNOUNCEMENT_CATEGORY_OPTIONS, DEPARTMENT_OPTIONS } from '@/data/fixtures';
import type { Announcement } from '@/data/types';

export interface BroadcastDialogProps {
  open: boolean;
  onClose: () => void;
  onBroadcast: (announcement: Announcement) => void;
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

export function BroadcastDialog({
  onBroadcast,
  onClose,
  open,
}: BroadcastDialogProps): React.JSX.Element {
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('general');
  const [audience, setAudience] = useState('all');
  const [content, setContent] = useState('');
  const [scheduled, setScheduled] = useState(false);
  const [scheduledAt, setScheduledAt] = useState('');

  function handleSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();

    const audienceLabel =
      DEPARTMENT_OPTIONS.find((option) => option.value === audience)?.label ?? 'All Employees';

    onBroadcast({
      audience: audience === 'all' ? 'All Employees' : audienceLabel,
      id: `an-${Date.now()}`,
      publishedAt: scheduled && scheduledAt ? scheduledAt : new Date().toISOString(),
      status: scheduled ? 'scheduled' : 'live',
      subject: title,
      summary: content,
    });

    setTitle('');
    setContent('');
    onClose();
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Broadcast Announcement"
      description="Reach your workforce instantly with priority updates."
      size="lg"
      icon={
        <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-brand-50">
          <Icon src={megaphoneBlue} size={20} />
        </span>
      }
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Discard Draft
          </Button>
          <Button
            type="submit"
            form="broadcast-form"
            leadingIcon={<Icon src={sendIcon} size={16} className="brightness-0 invert" />}
          >
            Broadcast Now
          </Button>
        </>
      }
    >
      <form id="broadcast-form" onSubmit={handleSubmit} className="flex flex-col gap-5">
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
                options={DEPARTMENT_OPTIONS}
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
