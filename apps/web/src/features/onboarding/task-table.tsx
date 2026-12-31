import { fmt, wd } from '@repo/domain';
import type { OnboardingBoard, OnboardingTask } from '@repo/types';

import { useDialog } from '@/app/dialog-url';
import { Button } from '@/design/button';
import { Chip } from '@/design/chip';
import { useConfirm } from '@/design/confirm-context';
import { Menu } from '@/design/menu';
import { Segmented } from '@/design/segmented';
import { Table, type TableRow } from '@/design/table';
import { useToast } from '@/design/toast-context';
import { errorText } from '@/lib/api-client';
import { useToday } from '@/lib/clock';
import { runSave } from '@/lib/run-save';

import { useFinishMine, usePersonInformation, useTaskStep } from './api';
import { RemindButton } from './information-parts';
import { LinkedText } from './note';
import { infoDone, infoIn, infoLate, isDone, PHASES, tasksIn, type TaskView } from './text';

const shortDay = (d: string) => fmt(d, { month: 'short', day: 'numeric' });
/** The dialog id of a task: `person|task`. */
export const taskKey = (userId: string, taskId: string): string => `${userId}|${taskId}`;

function StateChip({ task }: { task: OnboardingTask }): React.JSX.Element {
  if (isDone(task)) return <Chip kind="ok">Completed</Chip>;

  return task.state === 'OVERDUE' ? (
    <Chip kind="bad">Overdue</Chip>
  ) : (
    <Chip kind="warn">Pending</Chip>
  );
}

function Given({ on, by }: { on: string; by: string }): React.JSX.Element {
  return (
    <div>
      {shortDay(on)}
      <small className="also">{by}</small>
    </div>
  );
}

/** The buttons a new employee has for their own item (`tick`). */
function MyActions({ userId, task }: { userId: string; task: OnboardingTask }) {
  const dialog = useDialog();
  const toast = useToast();
  const finish = useFinishMine();
  const read = task.kind === 'READ';
  if (isDone(task) && !read) return <>None</>;
  if (read)
    return (
      <Button
        cls={isDone(task) ? 'sm' : 'sm pri'}
        href={dialog.href('otodo', { id: taskKey(userId, task.id) })}
        aria-label={`${isDone(task) ? 'View' : 'Read'}: ${task.title}`}
      >
        {isDone(task) ? 'View' : 'Read'}
      </Button>
    );

  return (
    <Button
      cls="sm pri"
      disabled={finish.isPending}
      aria-label={`Mark done: ${task.title}`}
      onClick={() => {
        runSave(finish, task.id, {
          onSuccess: ({ board }) => {
            toast(board?.completedOn ? 'Checklist completed' : 'Task completed');
          },
          onError: (cause) => {
            toast(errorText(cause));
          },
        });
      }}
    >
      Mark done
    </Button>
  );
}

/** HR sees one main button for a task. The other actions are in its menu (`hrActs`). */
function HrActions({ board, task }: { board: OnboardingBoard; task: OnboardingTask }) {
  const dialog = useDialog();
  const toast = useToast();
  const confirm = useConfirm();
  const step = useTaskStep();
  const name = board.person.fullName;
  const open = !isDone(task);
  // An item that doesn't hold up the HRMS, like the cake cutting, is one HR marks done.
  const own = open && task.free && task.kind === 'TODO';
  // What HR gave. HR can open it any time, also after the employee has read it.
  const has = task.kind === 'READ';
  const see = dialog.href('otodo', { id: taskKey(board.person.id, task.id) });

  const run = (s: 'done' | 'reopen' | 'follow-up' | 'remove', text: string) => {
    runSave(
      step,
      { id: task.id, step: s },
      {
        onSuccess: (next) => {
          toast(s === 'done' && next.board.completedOn ? 'Checklist completed' : text);
        },
        onError: (cause) => {
          toast(errorText(cause));
        },
      },
    );
  };
  const mark = () => {
    if (open) run('done', 'Task completed');
    else run('reopen', 'Task reopened');
  };
  const followUp = () => {
    void confirm({
      title: 'Send a follow-up?',
      text: `${name} gets an Inbox message: "${task.title}" is ${task.state === 'OVERDUE' ? 'overdue since' : 'due on'} ${fmt(task.dueOn)}.`,
      yes: 'Send follow-up',
      cls: 'pri',
    }).then((yes) => {
      if (yes) run('follow-up', `Follow-up sent to ${name}`);
    });
  };
  const remove = () => {
    void confirm({
      title: 'Remove this task?',
      text: `"${task.title}" is removed from ${name}'s checklist.`,
      yes: 'Remove task',
    }).then((yes) => {
      if (yes) run('remove', 'Task removed');
    });
  };

  return (
    <>
      {own ? (
        <Button
          cls="sm"
          disabled={step.isPending}
          onClick={mark}
          aria-label={`Mark done: ${task.title}`}
        >
          Mark done
        </Button>
      ) : open ? (
        <Button
          cls="sm"
          disabled={step.isPending}
          onClick={followUp}
          aria-label={`Follow up with ${name} about ${task.title}`}
        >
          Follow up
        </Button>
      ) : has ? (
        <Button cls="sm" href={see} aria-label={`View: ${task.title}`}>
          View
        </Button>
      ) : null}
      <Menu
        label={`More actions for ${task.title}`}
        items={[
          open && has && { icon: 'document', label: 'View', href: see },
          own
            ? { icon: 'send', label: 'Follow up', onClick: followUp }
            : { icon: 'check', label: open ? 'Mark done' : 'Reopen', onClick: mark },
          open && {
            icon: 'edit',
            label: 'Edit task',
            href: dialog.href('otask', { id: taskKey(board.person.id, task.id) }),
          },
          { icon: 'del', label: 'Remove task', onClick: remove, bad: true },
        ]}
      />
    </>
  );
}

/** The action of the information row, for HR (`infoRow`). */
function HrInformation({ userId, name }: { userId: string; name: string }) {
  const dialog = useDialog();
  const { data: info } = usePersonInformation(userId);
  if (!info) return <>None</>;
  if (!info.fields) return info.canRemind ? <RemindButton info={info} /> : <>None</>;

  return (
    <Button
      cls={info.canCheck ? 'sm pri' : 'sm'}
      href={dialog.href('infocheck', { id: userId })}
      aria-label={`${info.canCheck ? 'Check' : 'View'} the information of ${name}`}
    >
      {info.canCheck ? 'Check' : 'View'}
    </Button>
  );
}

/** The first row of every checklist: the employee information, checked by HR (`infoRow`). */
function informationRow(b: OnboardingBoard, hr: boolean, locked: boolean, today: string): TableRow {
  const i = b.information;
  const sub =
    i.status === 'MISSING'
      ? [
          locked ? 'The HRMS stays locked until this is filled in.' : '',
          i.remindedOn ? `Reminded on ${fmt(i.remindedOn)}.` : '',
        ]
          .filter(Boolean)
          .join(' ')
      : i.status === 'AGAIN'
        ? i.askedNote
        : `${i.sentOn ? `Last sent ${fmt(i.sentOn)}` : 'Filled in'}${i.approvedByName ? `, approved by ${i.approvedByName}` : ''}`;
  const chip =
    i.status === 'MISSING' ? (
      infoLate(b, today) ? (
        <Chip kind="bad">Overdue</Chip>
      ) : (
        <Chip kind="warn">Pending</Chip>
      )
    ) : i.status === 'AGAIN' ? (
      <Chip kind="bad">Send again</Chip>
    ) : i.status === 'CHECK' ? (
      <Chip kind="info">{hr ? 'To check' : 'HR is checking'}</Chip>
    ) : (
      <Chip kind="ok">Completed</Chip>
    );

  return {
    key: 'information',
    cells: [
      {
        className: 'wrap',
        content: (
          <>
            <strong>Employee information</strong>
            {sub ? <small>{sub}</small> : null}
          </>
        ),
      },
      ...(hr ? [<Given key="g" on={b.givenOn} by={b.givenByName} />] : []),
      wd(b.startsOn),
      chip,
      <span key="a" className="acts">
        {hr ? (
          <HrInformation userId={b.person.id} name={b.person.fullName} />
        ) : (
          <Button
            cls={i.status === 'AGAIN' || i.status === 'MISSING' ? 'sm pri' : 'sm'}
            href="/profile?at=info"
          >
            {i.status === 'AGAIN' ? 'Update' : i.status === 'MISSING' ? 'Fill in' : 'View'}
          </Button>
        )}
      </span>,
    ],
  };
}

const COLUMNS = (hr: boolean) => [
  { label: 'Task' },
  ...(hr ? [{ label: 'Assigned' }] : []),
  { label: 'Due' },
  { label: 'Status' },
  { label: 'Action', className: 'num' },
];

/** One person's checklist (`taskTable`), for themselves or for HR. */
export function TaskTable({
  board: b,
  view = '',
  hr = false,
  locked = false,
}: {
  board: OnboardingBoard;
  view?: TaskView;
  hr?: boolean;
  /** The person cannot use the other pages yet. */
  locked?: boolean;
}): React.JSX.Element {
  const today = useToday();
  const list = tasksIn(b, view);
  const row = (t: OnboardingTask): TableRow => ({
    key: t.id,
    cells: [
      {
        className: 'wrap',
        content: (
          <>
            <strong>{t.title}</strong>
            {t.doneOn ? (
              <small>
                Done {fmt(t.doneOn)}
                {t.doneByName ? ` by ${t.doneByName}` : ''}
              </small>
            ) : t.followedUpOn && hr ? (
              <small>Followed up {fmt(t.followedUpOn)}</small>
            ) : t.kind === 'TODO' && t.note ? (
              <small>
                <LinkedText text={t.note} />
              </small>
            ) : null}
          </>
        ),
      },
      ...(hr ? [<Given key="g" on={t.givenOn} by={t.givenByName} />] : []),
      wd(t.dueOn),
      <StateChip key="s" task={t} />,
      <span key="a" className="acts">
        {hr ? <HrActions board={b} task={t} /> : <MyActions userId={b.person.id} task={t} />}
      </span>,
    ],
  });
  // With one group only, for example the first day, the heading is left out.
  const one = new Set(list.map((t) => t.phase)).size < 2;
  const rows = one
    ? list.map(row)
    : PHASES.flatMap((name, i) => {
        const l = list.filter((t) => t.phase === i);
        const all = b.tasks.filter((t) => t.phase === i);
        if (!l.length) return [];
        return [
          {
            key: name,
            cells: [],
            heading: (
              <>
                {name}
                <small>
                  {all.filter(isDone).length} of {all.length} done
                </small>
              </>
            ),
          },
          ...l.map(row),
        ];
      });

  return (
    <Table
      columns={COLUMNS(hr)}
      rows={[...(infoIn(b, view, today) ? [informationRow(b, hr, locked, today)] : []), ...rows]}
      empty="No tasks here"
    />
  );
}

/** All, Pending, Completed and Overdue with their counts (`taskFilter`). */
export function TaskFilter({
  board: b,
  view,
  onChange,
}: {
  board: OnboardingBoard;
  view: TaskView;
  onChange: (v: TaskView) => void;
}): React.JSX.Element {
  const today = useToday();
  const over = b.tasks.filter((t) => t.state === 'OVERDUE').length + Number(infoLate(b, today));
  const open = b.tasks.filter((t) => !isDone(t)).length + Number(!infoDone(b.information));

  return (
    <Segmented
      label="Show tasks"
      value={view}
      onChange={onChange}
      options={[
        { value: '', label: `All ${String(b.total)}` },
        { value: 'pend', label: `Pending ${String(open)}` },
        { value: 'done', label: `Completed ${String(b.done)}` },
        ...(over || view === 'over'
          ? [{ value: 'over' as const, label: `Overdue ${String(over)}` }]
          : []),
      ]}
    />
  );
}
