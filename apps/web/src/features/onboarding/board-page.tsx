import { fmt } from '@repo/domain';
import type { PersonOnboarding } from '@repo/types';
import { useState } from 'react';
import { useParams } from 'react-router-dom';

import { useDialog } from '@/app/dialog-url';
import { Avatar } from '@/design/avatar';
import { Breadcrumb } from '@/design/breadcrumb';
import { Button } from '@/design/button';
import { Card } from '@/design/card';
import { Icon } from '@/design/icons';

import { usePersonOnboarding } from './api';
import { HrBar, HrItems, HrSwap } from './hr-checklist';
import { Progress } from './progress';
import { TaskFilter, TaskTable } from './task-table';
import { isFull, type TaskView } from './text';

const CRUMB = [{ label: 'Onboarding', to: '/onboarding' }];

/** This person cannot use the HRMS yet, and why (`sopWait`, sop.js). */
function Waiting({ x }: { x: PersonOnboarding }): React.JSX.Element | null {
  const dialog = useDialog();
  const { person, information } = x.board;
  if (!x.waiting || information.status === 'MISSING') return null;
  const { left, onlyRead, empty } = x.waiting;
  const word = onlyRead ? (left === 1 ? 'SOP' : 'SOPs') : left === 1 ? 'item' : 'items';

  return (
    <div className="obw">
      <div className="call icheck">
        <Icon name="warning" size={16} />
        <span>
          {empty
            ? `${person.fullName} has nothing on the checklist yet.`
            : `${person.fullName} has ${String(left)} ${word} left to ${onlyRead ? 'read' : 'finish'}.`}{' '}
          They can&apos;t use the other pages until{' '}
          {empty ? 'you add items and they finish them' : 'they finish all of them'}.
        </span>
        {empty ? (
          <span className="acts">
            <Button cls="sm" icon="plus" href={dialog.href('otask', { id: person.id })}>
              Add task
            </Button>
          </span>
        ) : null}
      </div>
    </div>
  );
}

/** One person's onboarding, for HR (`boardPage`, onboarding.js). */
export default function BoardPage(): React.JSX.Element | null {
  const { userId = '' } = useParams();
  const dialog = useDialog();
  const { data: x, isPending } = usePersonOnboarding(userId);
  const [view, setView] = useState<TaskView>('');
  if (isPending) return null;
  if (!x)
    return (
      <>
        <Breadcrumb items={CRUMB} current="Not found" />
        <div className="card empty">
          <b>No checklist for this person</b>
        </div>
      </>
    );
  const { board: b, hr } = x;
  const p = b.person;

  return (
    <>
      <Breadcrumb items={CRUMB} current={p.fullName} />
      <div className="head">
        <div className="mhead">
          <Avatar person={p} />
          <div>
            <h1>{p.fullName}</h1>
            <p>
              {p.jobTitle ? `${p.jobTitle}, joined` : 'Joined'} {fmt(b.startsOn)}. {b.templateName}
            </p>
          </div>
        </div>
        <div className="right">
          <Button href={`/workforce/${p.id}`}>View profile</Button>
          <Button cls="pri" icon="plus" href={dialog.href('otask', { id: p.id })}>
            Add task
          </Button>
        </div>
      </div>
      <Waiting x={x} />
      <div className="card obbar">
        <b>{isFull(b) ? 'All done' : 'Progress'}</b>
        <Progress done={b.done} total={b.total} />
      </div>
      <div className="grid">
        <Card
          title="Employee checklist"
          className="obt"
          right={<TaskFilter board={b} view={view} onChange={setView} />}
        >
          <TaskTable board={b} view={view} hr locked={!!x.waiting} />
        </Card>
      </div>
      {hr.items.length ? (
        <div className="grid">
          <Card
            title="HR checklist"
            right={
              <>
                <HrBar hr={hr} />
                <HrSwap hr={hr} lists={x.checklists.length} />
              </>
            }
          >
            <HrItems hr={hr} />
          </Card>
        </div>
      ) : null}
    </>
  );
}
