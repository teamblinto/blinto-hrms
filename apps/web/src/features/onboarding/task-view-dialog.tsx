import type { DialogRouteProps } from '@/app/dialog-url';
import { Button } from '@/design/button';
import { Dialog } from '@/design/dialog';
import { useToast } from '@/design/toast-context';
import { useSession } from '@/features/auth';
import { errorText } from '@/lib/api-client';
import { runSave } from '@/lib/run-save';

import { useFinishMine, useMyOnboarding, usePersonOnboarding } from './api';
import { TaskBody } from './note';
import { isDone } from './text';

/** One item: read its document, or look at it later (`otodo`, onboarding.js). */
export default function TaskViewDialog({
  params,
  onClose,
}: DialogRouteProps): React.JSX.Element | null {
  const [userId = '', taskId = ''] = (params.get('id') ?? '').split('|');
  const { user } = useSession();
  const mine = user.id === userId;
  const toast = useToast();
  const own = useMyOnboarding(mine);
  const other = usePersonOnboarding(mine ? null : userId);
  const finish = useFinishMine();
  const x = mine ? own.data : other.data;
  const t = x?.board?.tasks.find((k) => k.id === taskId);
  if (!x || !t) return null;
  const read = mine && t.kind === 'READ' && !isDone(t);

  return (
    <Dialog
      title={t.title}
      wide
      {...(mine ? {} : { sub: x.board?.person.fullName ?? '' })}
      onClose={onClose}
      onSubmit={() => {
        if (!read) return;
        runSave(finish, t.id, {
          onSuccess: ({ board }) => {
            onClose();
            toast(board?.completedOn ? 'Checklist completed' : 'Task completed');
          },
          onError: (cause) => {
            toast(errorText(cause));
          },
        });
      }}
      footer={
        read ? (
          <>
            <Button onClick={onClose}>Cancel</Button>
            <Button cls="pri" type="submit" disabled={finish.isPending}>
              I have read this
            </Button>
          </>
        ) : (
          <Button onClick={onClose}>Close</Button>
        )
      }
    >
      <div className="odoc">
        <TaskBody task={t} team={x.team} />
      </div>
    </Dialog>
  );
}
