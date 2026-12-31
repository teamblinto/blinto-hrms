import { canOffboard, fmt } from '@repo/domain';
import type { MemberDetail } from '@repo/types';

import { useDialog } from '@/app/dialog-url';
import { Button } from '@/design/button';
import { Call } from '@/design/call';
import { Card } from '@/design/card';
import { useToast } from '@/design/toast-context';
import { useActor } from '@/features/auth';
import { errorText } from '@/lib/api-client';
import { firstName } from '@/lib/first-name';
import { runSave } from '@/lib/run-save';

import { useUndoOffboard } from './api';

/** The last working day, with a way back, for someone who is leaving or has left. */
export function LeavingNotice({ p }: { p: MemberDetail }): React.JSX.Element | null {
  const actor = useActor();
  const toast = useToast();
  const undo = useUndoOffboard(p.id);
  if (!p.lastWorkingDay) return null;

  return (
    <>
      <Call kind="warn">
        Last working day {fmt(p.lastWorkingDay)}.{' '}
        {p.former ? 'Sign-in is blocked.' : 'Sign-in is blocked after that day.'}
      </Call>
      {canOffboard(actor, p) ? (
        <Button
          disabled={undo.isPending}
          onClick={() => {
            runSave(undo, undefined, {
              onSuccess: () => {
                toast('Offboarding undone');
              },
              onError: (cause) => {
                toast(errorText(cause));
              },
            });
          }}
        >
          Undo offboarding
        </Button>
      ) : null}
    </>
  );
}

/** "Offboarding" on the edit form (`addEmployee`, people.js). */
export function OffboardingCard({ p }: { p: MemberDetail }): React.JSX.Element | null {
  const actor = useActor();
  const dialog = useDialog();
  if (!canOffboard(actor, p)) return null;

  return (
    <Card title="Offboarding">
      <div className="body stack" style={{ gap: 12 }}>
        {p.lastWorkingDay ? (
          <LeavingNotice p={p} />
        ) : p.isLead ? (
          <p className="small">
            {p.fullName} leads {p.departmentName}. Assign a new lead before offboarding.
          </p>
        ) : (
          <>
            <p className="small">
              Set the last working day. After it, {firstName(p.fullName)} cannot sign in. Attendance
              and leave history are kept.
            </p>
            <Button cls="danger" href={dialog.href('offboard', { id: p.id })}>
              Offboard team member
            </Button>
          </>
        )}
      </div>
    </Card>
  );
}
