import { fmt } from '@repo/domain';
import type { HrItem, HrProgress } from '@repo/types';
import { type ReactNode, useState } from 'react';

import { useDialog } from '@/app/dialog-url';
import { Button } from '@/design/button';
import { Card } from '@/design/card';
import { Checkbox } from '@/design/checkbox';
import { Icon } from '@/design/icons';
import { useToast } from '@/design/toast-context';
import { Who } from '@/design/who';
import { errorText } from '@/lib/api-client';
import { runSave } from '@/lib/run-save';

import { useTickHr } from './api';
import { Progress } from './progress';
import { HR_WHEN } from './text';

export const hrLeft = (h: HrProgress): number => h.items.filter((x) => !x.doneOn).length;

export const HrBar = ({ hr }: { hr: HrProgress }): React.JSX.Element => (
  <Progress done={hr.items.length - hrLeft(hr)} total={hr.items.length} />
);

/** HR's own list, in the three groups of the first week (`hrItems`, hrlist.js). */
export function HrItems({ hr }: { hr: HrProgress }): React.JSX.Element {
  const toast = useToast();
  const tick = useTickHr();
  // The tick shows at once; the saved list follows.
  const [now, setNow] = useState<{ id: string; done: boolean } | null>(null);
  const isOn = (x: HrItem) => (now?.id === x.id ? now.done : !!x.doneOn);

  return (
    <div className="hrgs">
      {HR_WHEN.map((name, i) => {
        const list = hr.items.filter((x) => x.phase === i);
        if (!list.length) return null;
        return (
          <div key={name} role="group" aria-label={name}>
            <h3>{name}</h3>
            {list.map((x) => (
              <Checkbox
                key={x.id}
                checked={isOn(x)}
                onChange={(e) => {
                  const done = e.currentTarget.checked;
                  setNow({ id: x.id, done });
                  runSave(
                    tick,
                    { id: x.id, done },
                    {
                      onSuccess: (next) => {
                        if (done && !hrLeft(next))
                          toast(`HR checklist completed for ${hr.person.fullName}`);
                      },
                      onError: (cause) => {
                        toast(errorText(cause));
                      },
                      onSettled: () => {
                        setNow((s) => (s?.id === x.id ? null : s));
                      },
                    },
                  );
                }}
              >
                {x.title}
                {x.doneOn ? (
                  <small>
                    {x.doneByName ? `${x.doneByName}, ` : ''}
                    {fmt(x.doneOn)}
                  </small>
                ) : null}
              </Checkbox>
            ))}
          </div>
        );
      })}
    </div>
  );
}

/** Lets HR put one person on another list (`hrSwap`). */
export function HrSwap({ hr, lists }: { hr: HrProgress; lists: number }): React.JSX.Element | null {
  const dialog = useDialog();
  if (lists < 2 || !hrLeft(hr)) return null;

  return (
    <Button cls="sm" href={dialog.href('hrpick', { id: hr.person.id })}>
      Change checklist
    </Button>
  );
}

/** One row for each new employee, with one of them open (`hrCard`). */
export function HrCard({
  list,
  lists,
  right,
}: {
  list: HrProgress[];
  lists: number;
  right: ReactNode;
}): React.JSX.Element | null {
  const [open, setOpen] = useState<string | null>(null);
  const first = list[0];
  if (!first) return null;
  // '' = closed by hand. A person who is no longer in the list opens the first one.
  const on =
    open === null || (open && !list.some((h) => h.person.id === open)) ? first.person.id : open;

  return (
    <div className="grid">
      <Card title="HR checklist" right={right}>
        {list.map((h) => {
          const o = h.person.id === on;
          return (
            <div className="hrp" key={h.person.id}>
              <button
                type="button"
                aria-expanded={o}
                onClick={() => {
                  setOpen(o ? '' : h.person.id);
                }}
              >
                <Who
                  person={h.person}
                  sub={`Joined ${fmt(h.startsOn)}${lists > 1 ? `. ${h.checklistName}` : ''}`}
                />
                <HrBar hr={h} />
                <Icon name="chevdown" size={16} />
              </button>
              {o ? (
                <>
                  <HrItems hr={h} />
                  {lists > 1 && hrLeft(h) ? (
                    <div className="hrsw">
                      <HrSwap hr={h} lists={lists} />
                    </div>
                  ) : null}
                </>
              ) : null}
            </div>
          );
        })}
      </Card>
    </div>
  );
}
