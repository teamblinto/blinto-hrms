import { canManage } from '@repo/domain';
import type { DepartmentRow, MemberListItem } from '@repo/types';
import { useState } from 'react';

import type { DialogRouteProps } from '@/app/dialog-url';
import { Button } from '@/design/button';
import { Checkbox } from '@/design/checkbox';
import { Dialog } from '@/design/dialog';
import { useToast } from '@/design/toast-context';
import { Who } from '@/design/who';
import { useActor } from '@/features/auth';
import { errorText } from '@/lib/api-client';
import { runSave } from '@/lib/run-save';

import { useMembers, useSetMembers } from './api';
import { useDepartments } from './index';

/** "Design members" (`dmem`, people.js): who else works in a department. */
export default function DepartmentMembersDialog({
  params,
  onClose,
}: DialogRouteProps): React.JSX.Element | null {
  const actor = useActor();
  const { data: members } = useMembers();
  const { data: departments } = useDepartments();
  const d = departments?.find((x) => x.id === params.get('id'));
  if (!canManage(actor) || !members || !d) return null;

  return <MembersForm d={d} members={members} onClose={onClose} />;
}

function MembersForm({
  d,
  members,
  onClose,
}: {
  d: DepartmentRow;
  members: MemberListItem[];
  onClose: () => void;
}): React.JSX.Element {
  const toast = useToast();
  const save = useSetMembers(d.id);
  const main = (p: MemberListItem) => p.departmentId === d.id;
  const [on, setOn] = useState(
    () =>
      new Set(
        members.filter((p) => p.otherDepartments?.some((x) => x.id === d.id)).map((p) => p.id),
      ),
  );
  const list = members
    .filter((p) => !p.former && p.role !== 'OWNER')
    .sort((a, b) => Number(main(b)) - Number(main(a)) || a.fullName.localeCompare(b.fullName));

  return (
    <Dialog
      title={`${d.name} members`}
      onClose={onClose}
      onSubmit={() => {
        runSave(save, [...on], {
          onSuccess: ({ changed }) => {
            onClose();
            toast(changed ? `${d.name} members updated` : 'No changes');
          },
          onError: (cause) => {
            toast(errorText(cause));
          },
        });
      }}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button cls="pri" type="submit" disabled={save.isPending}>
            Save members
          </Button>
        </>
      }
    >
      <div className="stack" style={{ gap: 12 }}>
        <p className="small">
          Tick everyone who also works in {d.name}. Their line manager stays the lead of their main
          department.
        </p>
        <div className="mlist">
          {list.map((p) => (
            <Checkbox
              key={p.id}
              className="mrow"
              checked={main(p) || on.has(p.id)}
              disabled={main(p)}
              aria-label={p.fullName}
              onChange={(e) => {
                const next = new Set(on);
                if (e.currentTarget.checked) next.add(p.id);
                else next.delete(p.id);
                setOn(next);
              }}
            >
              <Who person={p} sub={main(p) ? 'Main department' : (p.departmentName ?? '')} />
            </Checkbox>
          ))}
        </div>
      </div>
    </Dialog>
  );
}
