import { typeLabel } from '@repo/domain';
import type { PersonBalance } from '@repo/types';
import { useState } from 'react';

import type { DialogRouteProps } from '@/app/dialog-url';
import { Button } from '@/design/button';
import { Dialog } from '@/design/dialog';
import { useToast } from '@/design/toast-context';
import { errorText } from '@/lib/api-client';

import { usePersonBalance, useSetPersonCategories } from './api';

function AssignForm({ d, onClose }: { d: PersonBalance; onClose: () => void }): React.JSX.Element {
  const toast = useToast();
  const save = useSetPersonCategories();
  const [types, setTypes] = useState(d.choices.filter((c) => c.added).map((c) => c.type));

  const onSubmit = async () => {
    try {
      const { changed } = await save.mutateAsync({ userId: d.person.id, types });
      toast(changed ? 'Leave categories updated' : 'No changes');
      onClose();
    } catch (cause) {
      toast(errorText(cause));
    }
  };

  return (
    <Dialog
      title="Leave categories"
      onClose={onClose}
      onSubmit={() => void onSubmit()}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          {d.choices.length ? (
            <Button cls="pri" type="submit" disabled={save.isPending}>
              Save categories
            </Button>
          ) : null}
        </>
      }
    >
      <div className="stack" style={{ gap: 12 }}>
        <p className="small">
          {d.person.fullName} can already use {d.usable.join(', ')}. Tick any other category to add
          it for this person.
        </p>
        {d.choices.length ? (
          <div className="mlist">
            {d.choices.map((c) => (
              <label key={c.type} className="check mrow">
                <input
                  type="checkbox"
                  checked={types.includes(c.type)}
                  onChange={(e) => {
                    const on = e.currentTarget.checked;
                    setTypes((l) => (on ? [...l, c.type] : l.filter((x) => x !== c.type)));
                  }}
                />
                <span className="who">
                  <span>
                    <strong>{typeLabel(c.name)}</strong>
                    <small>{c.summary}</small>
                  </span>
                </span>
              </label>
            ))}
          </div>
        ) : (
          <p>Every category is already available.</p>
        )}
      </div>
    </Dialog>
  );
}

/** Extra leave categories for one person (`lassign`, entitle.js). */
export default function AssignCategoriesDialog({
  params,
  onClose,
}: DialogRouteProps): React.JSX.Element | null {
  const d = usePersonBalance(params.get('id') ?? '').data;

  return d?.canAdjust ? <AssignForm d={d} onClose={onClose} /> : null;
}
