import { categoryWho, dayLabel, fmt, typeLabel } from '@repo/domain';
import type { LeaveCategoryView, LeaveRulesView, ScheduledLeaveChange } from '@repo/types';

import { useDialog } from '@/app/dialog-url';
import { Button } from '@/design/button';
import { Card } from '@/design/card';
import { Chip } from '@/design/chip';
import { useConfirm } from '@/design/confirm-context';
import { Table } from '@/design/table';
import { useToast } from '@/design/toast-context';
import { errorText } from '@/lib/api-client';

import { useRemoveScheduled, useSetCategoryActive } from './api';

/** "Leave categories" on the rules page (`categoriesCard`, entitle.js). */
export function CategoriesCard({ view }: { view: LeaveRulesView }): React.JSX.Element {
  const { href } = useDialog();
  const confirm = useConfirm();
  const toast = useToast();
  const setActive = useSetCategoryActive();
  const edit = view.canEdit;
  const toggle = async (c: LeaveCategoryView) => {
    const off = c.active;
    const word = typeLabel(c.name);
    const yes = await confirm({
      title: `Turn ${off ? 'off' : 'on'} ${word.toLowerCase()}?`,
      text: off
        ? 'Nobody can apply for it any more. Leave already taken stays in the history.'
        : 'People who are eligible can apply for it again.',
      yes: off ? 'Turn off' : 'Turn on',
      cls: off ? 'danger' : 'pri',
    });
    if (!yes) return;
    try {
      await setActive.mutateAsync({ code: c.code, active: !off });
      toast(`${word} turned ${off ? 'off' : 'on'}`);
    } catch (cause) {
      toast(errorText(cause));
    }
  };

  return (
    <Card
      title="Leave categories"
      className="catst"
      right={
        edit ? (
          <Button cls="sm pri" icon="plus" href={href('cat')}>
            Add category
          </Button>
        ) : undefined
      }
    >
      <Table
        columns={[
          { label: 'Category' },
          { label: 'Allocated days' },
          { label: 'Days counted' },
          { label: 'Who can use it', className: 'wrap' },
          { label: 'Status' },
          ...(edit ? [{ label: 'Action', className: 'num' }] : []),
        ]}
        rows={view.categories.map((c) => ({
          key: c.code,
          cells: [
            <strong key="n">{typeLabel(c.name)}</strong>,
            `${dayLabel(c.days)} ${c.per === 'YEAR' ? 'every year' : 'each time'}`,
            c.count === 'ALL' ? 'Every calendar day' : 'Working days',
            categoryWho(c, c.people),
            c.active ? (
              <Chip key="s" kind="ok">
                On
              </Chip>
            ) : (
              <Chip key="s" kind="neutral">
                Off
              </Chip>
            ),
            ...(edit
              ? [
                  <span key="a" className="acts">
                    {c.assignedOnly && c.active ? (
                      <Button
                        cls="sm"
                        href={href('catppl', { id: c.code })}
                        aria-label={`People who can use ${c.name} leave`}
                      >
                        People
                      </Button>
                    ) : null}
                    {c.active ? (
                      <Button
                        cls="sm"
                        icon="edit"
                        href={href('cat', { id: c.code })}
                        aria-label={`Edit ${c.name} leave`}
                      >
                        Edit
                      </Button>
                    ) : null}
                    {c.core ? null : (
                      <Button
                        cls="sm"
                        aria-label={`Turn ${c.active ? 'off' : 'on'} ${c.name} leave`}
                        onClick={() => void toggle(c)}
                      >
                        {c.active ? 'Turn off' : 'Turn on'}
                      </Button>
                    )}
                  </span>,
                ]
              : []),
          ],
        }))}
      />
      <div className="foot">
        Leave without pay has no balance and is always available to full time employees.
      </div>
    </Card>
  );
}

/** "Scheduled changes" (`planCard`, entitle.js); nothing when none wait. */
export function ScheduledCard({ view }: { view: LeaveRulesView }): React.JSX.Element | null {
  const confirm = useConfirm();
  const toast = useToast();
  const remove = useRemoveScheduled();
  if (!view.scheduled.length) return null;
  const onRemove = async (x: ScheduledLeaveChange) => {
    const yes = await confirm({
      title: 'Remove this scheduled change?',
      text: `${x.text}. It will not start on ${fmt(x.startsOn)}.`,
      yes: 'Remove change',
    });
    if (!yes) return;
    try {
      await remove.mutateAsync(x.id);
      toast('Scheduled change removed');
    } catch (cause) {
      toast(errorText(cause));
    }
  };

  return (
    <div className="stack planc">
      <Card title="Scheduled changes">
        <Table
          columns={[
            { label: 'Change', className: 'wrap' },
            { label: 'Starts' },
            { label: 'Set by' },
            { label: 'Action', className: 'num' },
          ]}
          rows={view.scheduled.map((x) => ({
            key: x.id,
            cells: [
              x.text,
              fmt(x.startsOn),
              x.setByName,
              view.canEdit ? (
                <Button key="r" cls="sm" onClick={() => void onRemove(x)}>
                  Remove
                </Button>
              ) : (
                ''
              ),
            ],
          }))}
        />
      </Card>
    </div>
  );
}
