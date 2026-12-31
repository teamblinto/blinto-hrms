import { canManage } from '@repo/domain';
import type { NotificationItem } from '@repo/types';
import { useState } from 'react';
import { Link } from 'react-router-dom';

import { useDialog } from '@/app/dialog-url';
import { Button } from '@/design/button';
import { Card } from '@/design/card';
import { useConfirm } from '@/design/confirm-context';
import { Icon, type IconName } from '@/design/icons';
import { Segmented } from '@/design/segmented';
import { Select } from '@/design/select';
import { useToast } from '@/design/toast-context';
import { useActor } from '@/features/auth';
import { errorText } from '@/lib/api-client';

import { useDeleteAnnouncement, useInbox, useMark } from './api';
import { MESSAGE_TYPES, newestFirst, typeOf } from './messages';

type Box = 'unread' | 'read';

/** `noteItem(n, 1)` (inbox.js): one message. */
function Message({ n }: { n: NotificationItem }): React.JSX.Element {
  const mark = useMark();
  const remove = useDeleteAnnouncement();
  const confirm = useConfirm();
  const toast = useToast();
  const opened = () => {
    if (!n.read) mark.mutate({ keys: [n.key], read: true });
  };
  const onDelete = async () => {
    const yes = await confirm({
      title: 'Delete this announcement?',
      text: `${n.title} disappears from everyone's Inbox. This cannot be undone.`,
      yes: 'Delete announcement',
    });
    if (!yes) return;
    try {
      await remove.mutateAsync(n.key.slice('post:'.length));
      toast('Announcement deleted');
    } catch (cause) {
      toast(errorText(cause));
    }
  };

  return (
    <article className={n.read ? 'read' : undefined}>
      <span className={`tile ${n.kind}`}>
        <Icon name={n.icon as IconName} />
      </span>
      <div>
        {n.href ? (
          <Link to={n.href} onClick={opened}>
            <b>{n.title}</b>
          </Link>
        ) : (
          <b>{n.title}</b>
        )}
        <p>{n.text}</p>
        <small>
          {typeOf(n)}, {n.when}
        </small>
        {n.cta ? (
          <div>
            <Button cls="sm pri" href={n.href} onClick={opened}>
              {n.cta}
            </Button>
          </div>
        ) : null}
      </div>
      {n.canDelete ? (
        <button type="button" className="link mread" onClick={() => void onDelete()}>
          Delete
        </button>
      ) : null}
      <button
        type="button"
        className="link mread"
        onClick={() => {
          mark.mutate({ keys: [n.key], read: !n.read });
        }}
      >
        {n.read ? 'Mark as unread' : 'Mark as read'}
      </button>
    </article>
  );
}

/** Inbox (`inbox()`, inbox.js): every message for the signed-in person. */
export default function InboxPage(): React.JSX.Element {
  const actor = useActor();
  const { href } = useDialog();
  const mark = useMark();
  const { data, isPending } = useInbox();
  const [box, setBox] = useState<Box>('unread');
  const [type, setType] = useState('');
  const all = newestFirst(data?.items ?? []);
  const unread = all.filter((n) => !n.read);
  const read = all.filter((n) => n.read);
  const list = (box === 'read' ? read : unread).filter((n) => !type || typeOf(n) === type);

  return (
    <>
      <div className="head wfhead">
        <h1>Inbox</h1>
        <div className="right">
          {canManage(actor) ? (
            <Button icon="horn" href={href('broadcast')}>
              New announcement
            </Button>
          ) : null}
          <Segmented<Box>
            label="Messages"
            options={[
              { value: 'unread', label: `Unread ${String(unread.length)}` },
              { value: 'read', label: `Read ${String(read.length)}` },
            ]}
            value={box}
            onChange={setBox}
          />
        </div>
      </div>
      <Card
        title={box === 'read' ? 'Read messages' : 'Unread messages'}
        className="inboxc"
        right={
          <>
            {unread.length && box === 'unread' ? (
              <button
                type="button"
                className="link"
                onClick={() => {
                  mark.mutate({ keys: unread.map((n) => n.key), read: true });
                }}
              >
                Mark all as read
              </button>
            ) : null}
            <Select
              filter
              label="Message type"
              placeholder="All messages"
              options={MESSAGE_TYPES}
              value={type}
              onChange={setType}
            />
          </>
        }
      >
        <div className="nlist inboxl">
          {list.map((n) => (
            <Message key={n.key} n={n} />
          ))}
          {list.length || isPending ? null : (
            <div className="empty">
              <b>{box === 'read' ? 'No read messages' : 'You are up to date'}</b>
              {type ? <p>Nothing under {type}.</p> : null}
            </div>
          )}
        </div>
      </Card>
    </>
  );
}
