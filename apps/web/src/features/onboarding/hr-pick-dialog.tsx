import { useState } from 'react';

import type { DialogRouteProps } from '@/app/dialog-url';
import { Button } from '@/design/button';
import { Dialog } from '@/design/dialog';
import { Field } from '@/design/field';
import { Select } from '@/design/select';
import { useToast } from '@/design/toast-context';
import { errorText } from '@/lib/api-client';
import { runSave } from '@/lib/run-save';

import { usePersonOnboarding, usePickChecklist } from './api';

/** "Change HR checklist" (`hrpick`, hrlist.js). */
export default function HrPickDialog({
  params,
  onClose,
}: DialogRouteProps): React.JSX.Element | null {
  const id = params.get('id');
  const toast = useToast();
  const { data: x } = usePersonOnboarding(id);
  const pick = usePickChecklist(id ?? '');
  const [chosen, setChosen] = useState<string | null>(null);
  if (!x) return null;
  const now = x.hr.checklistId ?? '';
  const value = chosen ?? now;
  const name = x.board.person.fullName;

  return (
    <Dialog
      title="Change HR checklist"
      sub={name}
      onClose={onClose}
      onSubmit={() => {
        if (value === now) {
          onClose();
          return;
        }
        runSave(pick, value, {
          onSuccess: (next) => {
            onClose();
            toast(`${name} now has ${next.hr.checklistName}`);
          },
          onError: (cause) => {
            toast(errorText(cause));
          },
        });
      }}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button cls="pri" type="submit" disabled={pick.isPending}>
            Change checklist
          </Button>
        </>
      }
    >
      <div className="form">
        <Field label="Checklist" full help="Items already ticked stay ticked.">
          <Select
            required
            options={x.checklists.map((l) => ({ value: l.id, label: l.name }))}
            value={value}
            onChange={setChosen}
          />
        </Field>
      </div>
    </Dialog>
  );
}
