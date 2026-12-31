import { fmt, noteSummary } from '@repo/domain';
import type { OnboardingTask } from '@repo/types';
import { useEffect, useRef, useState } from 'react';

import { Button } from '@/design/button';
import { Call } from '@/design/call';
import { Card } from '@/design/card';
import { Chip } from '@/design/chip';
import { Icon } from '@/design/icons';
import { useToast } from '@/design/toast-context';
import { useAuth, useSession } from '@/features/auth';
import { errorText } from '@/lib/api-client';
import { cn } from '@/lib/cn';
import { firstName } from '@/lib/first-name';
import { runSave } from '@/lib/run-save';

import { useFinishMine, useMyOnboarding } from './api';
import { TaskBody } from './note';
import { isDone, onlyRead, stepsOf } from './text';

const lineOf = (t: OnboardingTask): string =>
  noteSummary(t.note) || (t.builtin ? 'Your line manager, and who helps with what.' : '');

/** Second step of the first day (`reading`, sop.js): the list left, the open document right. */
export default function ReadingPage(): React.JSX.Element | null {
  const { user } = useSession();
  const { reload } = useAuth();
  const toast = useToast();
  const { data } = useMyOnboarding();
  const finish = useFinishMine();
  const [picked, setPicked] = useState('');
  const [moved, setMoved] = useState(0);
  const doc = useRef<HTMLDivElement>(null);

  const board = data?.board;
  const steps = board ? stepsOf(board) : [];
  const left = steps.filter((x) => !isDone(x));
  const open = !!board && board.tasks.length > 0 && !left.length;

  // HR marked the last item done: the HRMS opens.
  useEffect(() => {
    if (open) void reload();
  }, [open, reload]);

  // HR may add items, or mark one done, while this page is open.
  const { refetch } = useMyOnboarding();
  useEffect(() => {
    const timer = setInterval(() => void refetch(), 60_000);
    return () => {
      clearInterval(timer);
    };
  }, [refetch]);

  // Shows the start of the open document, and tells screen readers about it (`showDoc`).
  useEffect(() => {
    const d = doc.current;
    if (!moved || !d) return;
    const h = d.querySelector<HTMLElement>('h2, b');
    if (h) {
      h.tabIndex = -1;
      h.focus({ preventScroll: true });
    }
    const y = d.getBoundingClientRect().top;
    if (y < 70 || y > innerHeight / 2) scrollTo(0, scrollY + y - 80);
  }, [moved]);

  if (!data) return null;
  const docs = steps.length > 0 && onlyRead(steps);
  const t = steps.find((x) => x.id === picked) ?? left[0];
  const next = left.find((x) => x !== t);
  const followUp = left
    .map((x) => x.followedUpOn)
    .filter((x): x is string => !!x)
    .sort()
    .at(-1);
  const { team } = data;
  const join = [
    team.jobTitle ? `as ${team.jobTitle}` : '',
    team.departmentName ? `in ${team.departmentName}` : '',
  ].filter(Boolean);
  const welcome = join.length
    ? `You join ${join.join(' ')}${team.managerName ? `, and your line manager is ${team.managerName}` : ''}. `
    : '';

  const done = (x: OnboardingTask) => {
    runSave(finish, x.id, {
      onSuccess: () => {
        setPicked('');
        setMoved((n) => n + 1);
        toast(
          next
            ? x.kind === 'READ'
              ? 'Marked as read'
              : 'Task completed'
            : 'Your first day items are complete. You can use the HRMS now.',
        );
      },
      onError: (cause) => {
        toast(errorText(cause));
      },
    });
  };

  return (
    <>
      <div className="head">
        <div>
          <h1>Good to have you here, {firstName(user.fullName)}</h1>
          <p className="sopwel">
            {welcome}
            {docs
              ? 'These SOPs explain how we work at Blinto. Read them one by one, and the HRMS opens after the last one.'
              : 'Complete your first day items one by one, and the HRMS opens after the last one.'}
          </p>
        </div>
      </div>
      {followUp ? (
        <div className="obw">
          <Call kind="warn">
            HR sent you a follow-up on {fmt(followUp)}. Please finish your items.
          </Call>
        </div>
      ) : null}
      <div className="sopgrid">
        <Card
          title={docs ? 'Your SOPs' : 'Your first day'}
          right={
            steps.length ? (
              <span className="small">
                {steps.length - left.length} of {steps.length} {docs ? 'read' : 'done'}
              </span>
            ) : null
          }
        >
          {steps.length ? (
            <ul className="soplist">
              {steps.map((x) => (
                <li key={x.id}>
                  <button
                    type="button"
                    className="soprow"
                    aria-current={x === t ? 'true' : undefined}
                    onClick={() => {
                      setPicked(x.id);
                      setMoved((n) => n + 1);
                    }}
                  >
                    <span className={cn('sopmark', isDone(x) && 'ok')}>
                      <Icon
                        name={isDone(x) ? 'check' : x.kind === 'READ' ? 'document' : 'tasks'}
                        size={16}
                      />
                    </span>
                    <span>
                      <b>{x.title}</b>
                      <small>{lineOf(x)}</small>
                      <span className="sr">{isDone(x) ? 'Done' : 'To do'}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="body small">No items yet</p>
          )}
        </Card>
        <div ref={doc} style={{ minWidth: 0 }}>
          {t ? (
            <Card
              title={t.title}
              className="sopdoc"
              right={
                isDone(t) ? <Chip kind="ok">{t.kind === 'READ' ? 'Read' : 'Done'}</Chip> : null
              }
            >
              <div className="body odoc">
                {t.note || t.builtin ? (
                  <TaskBody task={t} team={team} />
                ) : (
                  <p>Mark it done when you have finished it.</p>
                )}
              </div>
              {isDone(t) ? null : (
                <div className="foot sopfoot">
                  <Button
                    cls="pri"
                    disabled={finish.isPending}
                    onClick={() => {
                      done(t);
                    }}
                  >
                    {t.kind === 'READ' ? 'I have read this' : 'Mark done'}
                    {next ? `, next: ${next.title}` : ', open the HRMS'}
                  </Button>
                </div>
              )}
            </Card>
          ) : (
            <div className="card empty sopdoc">
              <b>Waiting for HR</b>
              <p>
                HR is still choosing your first day items. They show here as soon as HR adds them.
              </p>
            </div>
          )}
        </div>
      </div>
    </>
  );
}
