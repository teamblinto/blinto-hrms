import { canAssignLeads } from '@repo/domain';
import { useState } from 'react';

import { type DialogRouteProps, useDialog } from '@/app/dialog-url';
import { Button } from '@/design/button';
import { Call } from '@/design/call';
import { Dialog } from '@/design/dialog';
import { Field } from '@/design/field';
import { MESSAGES } from '@/design/messages';
import { Select } from '@/design/select';
import { useToast } from '@/design/toast-context';
import { useActor } from '@/features/auth';
import { ApiError } from '@/lib/api-client';
import { runSave } from '@/lib/run-save';

import { useAssignLead } from './api';
import { useDepartments } from './index';

/** Change department lead (people.js:49-60). `id` is the department id. */
export default function LeadDialog({
  params,
  onClose,
}: DialogRouteProps): React.JSX.Element | null {
  const actor = useActor();
  const toast = useToast();
  const dialog = useDialog();
  const { data: departments } = useDepartments();
  const assign = useAssignLead();
  const [lead, setLead] = useState('');
  const [error, setError] = useState('');
  const d = departments?.find((x) => x.id === params.get('id'));

  if (!canAssignLeads(actor) || !d) return null;
  if (!d.leadCandidates.length)
    return (
      <Dialog
        title={d.lead ? 'Change department lead' : 'Assign department lead'}
        sub={d.name}
        onClose={onClose}
        footer={
          <>
            <Button onClick={onClose}>Cancel</Button>
            <Button cls="pri" href={dialog.href('dmem', { id: d.id, tab: 'depts' })}>
              Add members
            </Button>
          </>
        }
      >
        <div className="stack" style={{ gap: 12 }}>
          {d.lead ? (
            <p>
              Current lead: <b>{d.lead.fullName}</b>
            </p>
          ) : null}
          <Call kind="info">
            Nobody else in {d.name} can lead it yet. A lead must be a full time member of the
            department. Add members to {d.name} first.
          </Call>
        </div>
      </Dialog>
    );
  const open = d.pendingManagerCount;

  return (
    <Dialog
      title={d.lead ? 'Change department lead' : 'Assign department lead'}
      sub={d.name}
      onClose={onClose}
      onSubmit={() => {
        const p = d.leadCandidates.find((x) => x.id === lead);
        if (!p) {
          setError(MESSAGES.required);
          return;
        }
        runSave(
          assign,
          { departmentId: d.id, userId: p.id },
          {
            onSuccess: () => {
              onClose();
              toast(`${p.fullName} now leads ${d.name}`);
            },
            onError: (cause) => {
              setError(
                cause instanceof ApiError
                  ? (cause.fieldError('userId') ?? cause.message)
                  : String(cause),
              );
            },
          },
        );
      }}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button cls="pri" type="submit" disabled={assign.isPending}>
            Assign lead
          </Button>
        </>
      }
    >
      <div className="form">
        <p className="full">
          {d.lead ? (
            <>
              Current lead: <b>{d.lead.fullName}</b>
            </>
          ) : (
            `${d.name} has no lead yet. Leave requests go straight to HR.`
          )}
        </p>
        <Field
          label="New lead"
          full
          error={error}
          help={`Full time members of ${d.name}. To pick someone else, add them with Members first.`}
        >
          <Select
            required
            placeholder="Select a team member"
            options={d.leadCandidates.map((p) => ({ value: p.id, label: p.fullName }))}
            value={lead}
            onChange={(v) => {
              setLead(v);
              setError('');
            }}
          />
        </Field>
        {open ? (
          <Call kind="info" className="full">
            {open === 1 ? '1 leave request is' : `${String(open)} leave requests are`} waiting for
            the line manager. The new lead takes over. If the new lead is the one asking, it goes to
            HR or Admin.
          </Call>
        ) : null}
      </div>
    </Dialog>
  );
}
