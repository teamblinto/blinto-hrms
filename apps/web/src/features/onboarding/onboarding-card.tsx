import { fmt } from '@repo/domain';
import type { MemberDetail } from '@repo/types';
import { type ReactNode, useState } from 'react';

import { Button } from '@/design/button';
import { Card } from '@/design/card';
import { Chip } from '@/design/chip';
import { Icon } from '@/design/icons';

import { usePersonOnboarding } from './api';
import { HrBar, HrItems, hrLeft } from './hr-checklist';
import { Progress } from './progress';
import { TaskTable } from './task-table';
import { isFull } from './text';

function Part({
  title,
  bar,
  done,
  open,
  onToggle,
  children,
}: {
  title: string;
  bar: ReactNode;
  /** The day it was finished; '' when finished without a day, null when it is not. */
  done: string | null;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <>
      <button type="button" aria-expanded={open} onClick={onToggle}>
        <b>{title}</b>
        {bar}
        <span>
          {done === null ? 'Not finished' : done ? `Completed ${fmt(done)}` : 'Completed'}
        </span>
        <Icon name="chevdown" size={16} />
      </button>
      {open ? children : null}
    </>
  );
}

/** On a team member's page (`obCard`): both checklists, which open and close. */
export function OnboardingCard({ member }: { member: MemberDetail }): React.JSX.Element | null {
  const { data: x, isPending } = usePersonOnboarding(member.role === 'OWNER' ? null : member.id);
  const [emp, setEmp] = useState(false);
  // HR's part starts open when there is still something to tick.
  const [own, setOwn] = useState<boolean | null>(null);
  if (member.role === 'OWNER' || isPending) return null;
  if (!x)
    return (
      <div className="grid">
        <Card title="Onboarding">
          <p className="body obnone">
            No onboarding record. They joined before the checklists were used.
          </p>
        </Card>
      </div>
    );
  const { board: b, hr } = x;
  const empDone = isFull(b);
  const hrDone = !hrLeft(hr);
  const last = hr.items
    .map((i) => i.doneOn ?? '')
    .sort()
    .at(-1);

  return (
    <div className="grid">
      <Card
        title="Onboarding"
        className="obt"
        right={
          <>
            <Chip kind={empDone && hrDone ? 'ok' : 'warn'}>
              {empDone && hrDone ? 'Completed' : 'In progress'}
            </Chip>
            <Button cls="sm" href={`/onboarding/${member.id}`}>
              View employee checklist
            </Button>
          </>
        }
      >
        <div className="obsum">
          <Part
            title="Employee checklist"
            bar={<Progress done={b.done} total={b.total} />}
            done={empDone ? (b.completedOn ?? '') : null}
            open={emp}
            onToggle={() => {
              setEmp((o) => !o);
            }}
          >
            <div className="obemp">
              <TaskTable board={b} hr locked={!!x.waiting} />
            </div>
          </Part>
          {hr.items.length ? (
            <Part
              title="HR checklist"
              bar={<HrBar hr={hr} />}
              done={hrDone ? (last ?? '') : null}
              open={own ?? !hrDone}
              onToggle={() => {
                setOwn((o) => !(o ?? !hrDone));
              }}
            >
              <div className="obhr">
                <HrItems hr={hr} />
              </div>
            </Part>
          ) : null}
        </div>
      </Card>
    </div>
  );
}
