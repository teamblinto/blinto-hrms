import { typeLabel } from '@repo/domain';
import type { EmployeeBalance, LeaveCategory } from '@repo/types';
import { useState } from 'react';

import type { DialogRouteProps } from '@/app/dialog-url';
import { Button } from '@/design/button';
import { Dialog } from '@/design/dialog';
import { useToast } from '@/design/toast-context';
import { Who } from '@/design/who';
import { errorText } from '@/lib/api-client';

import { useLeaveBalances, useSetCategoryPeople } from './api';

function PeopleForm({
  category,
  people,
  onClose,
}: {
  category: LeaveCategory;
  people: readonly EmployeeBalance[];
  onClose: () => void;
}): React.JSX.Element {
  const toast = useToast();
  const save = useSetCategoryPeople();
  const has = (e: EmployeeBalance) =>
    [...e.balances, ...e.events].some((x) => x.type === category.code);
  // Sorted once, so rows don't jump while ticking.
  const [list] = useState(() =>
    [...people].sort(
      (a, b) =>
        Number(has(b)) - Number(has(a)) || a.person.fullName.localeCompare(b.person.fullName),
    ),
  );
  const [ids, setIds] = useState(() => list.filter(has).map((e) => e.person.id));

  const onSubmit = async () => {
    try {
      const { changed: n } = await save.mutateAsync({ code: category.code, userIds: ids });
      toast(
        n
          ? `${typeLabel(category.name)} updated for ${n === 1 ? '1 person' : `${String(n)} people`}`
          : 'No changes',
      );
      onClose();
    } catch (cause) {
      toast(errorText(cause));
    }
  };

  return (
    <Dialog
      title={`${typeLabel(category.name)}, people`}
      onClose={onClose}
      onSubmit={() => void onSubmit()}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button cls="pri" type="submit" disabled={save.isPending}>
            Save people
          </Button>
        </>
      }
    >
      <div className="stack" style={{ gap: 12 }}>
        <p className="small">
          Tick everyone who can apply for it. They get an Inbox message when you save.
        </p>
        <div className="mlist">
          {list.map(({ person }) => (
            <label key={person.id} className="check mrow">
              <input
                type="checkbox"
                checked={ids.includes(person.id)}
                onChange={(e) => {
                  const on = e.currentTarget.checked;
                  setIds((l) => (on ? [...l, person.id] : l.filter((x) => x !== person.id)));
                }}
              />
              <Who person={person} sub={person.departmentName ?? ''} />
            </label>
          ))}
        </div>
      </div>
    </Dialog>
  );
}

/** People who can use a category only HR gives (`catppl`, entitle.js). */
export default function CategoryPeopleDialog({
  params,
  onClose,
}: DialogRouteProps): React.JSX.Element | null {
  const data = useLeaveBalances().data;
  const category = data?.categories.find((c) => c.code === params.get('id') && c.assignedOnly);
  if (!data || !category) return null;

  return (
    <PeopleForm
      category={category}
      people={data.people.filter((e) => e.canAdjust)}
      onClose={onClose}
    />
  );
}
