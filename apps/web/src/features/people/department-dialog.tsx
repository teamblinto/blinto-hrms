import { canAssignLeads } from '@repo/domain';
import { useState } from 'react';

import type { DialogRouteProps } from '@/app/dialog-url';
import { Button } from '@/design/button';
import { Dialog } from '@/design/dialog';
import { Field, Input } from '@/design/field';
import { MESSAGES } from '@/design/messages';
import { Select } from '@/design/select';
import { useToast } from '@/design/toast-context';
import { useActor } from '@/features/auth';
import { ApiError, errorText } from '@/lib/api-client';
import { useToday } from '@/lib/clock';
import { runSave } from '@/lib/run-save';

import { useAddDepartment, useMembers } from './api';
import { useDepartments } from './index';

/** "Add department" (`dept`, people.js): Admin or the Owner; the lead moves into it. */
export default function DepartmentDialog({ onClose }: DialogRouteProps): React.JSX.Element | null {
  const actor = useActor();
  const today = useToday();
  const toast = useToast();
  const { data: members = [] } = useMembers();
  const { data: departments = [] } = useDepartments();
  const add = useAddDepartment();
  const [name, setName] = useState('');
  const [lead, setLead] = useState('none');
  const [errors, setErrors] = useState<{ name?: string | undefined; lead?: string | undefined }>(
    {},
  );
  if (!canAssignLeads(actor)) return null;
  // A full time member who leads nothing else (`freeLeads`).
  const leading = new Set(departments.map((d) => d.lead?.id));
  const free = members.filter(
    (p) =>
      !p.former &&
      p.employmentType === 'FULL_TIME' &&
      p.role !== 'OWNER' &&
      p.joinedOn <= today &&
      !leading.has(p.id),
  );

  return (
    <Dialog
      title="Add department"
      onClose={onClose}
      onSubmit={() => {
        const n = name.trim().replace(/\s+/g, ' ');
        if (!n) {
          setErrors({ name: MESSAGES.required });
          return;
        }
        runSave(
          add,
          { name: n, leadUserId: lead === 'none' ? null : lead },
          {
            onSuccess: () => {
              onClose();
              toast(`${n} added`);
            },
            onError: (cause) => {
              const e = cause instanceof ApiError ? cause : null;
              const found = { name: e?.fieldError('name'), lead: e?.fieldError('leadUserId') };
              setErrors(found);
              if (!found.name && !found.lead) toast(errorText(cause));
            },
          },
        );
      }}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button cls="pri" type="submit" disabled={add.isPending}>
            Add department
          </Button>
        </>
      }
    >
      <div className="form">
        <Field label="Department name" full error={errors.name}>
          <Input
            required
            maxLength={60}
            placeholder="e.g. Customer Success"
            value={name}
            onChange={(e) => {
              setName(e.currentTarget.value);
              setErrors({});
            }}
          />
        </Field>
        <Field
          label="Lead"
          optional
          full
          error={errors.lead}
          help="The lead moves into this department. Without a lead, leave requests go straight to HR."
        >
          <Select
            options={[
              { value: 'none', label: 'No lead yet' },
              ...free.map((p) => ({ value: p.id, label: p.fullName })),
            ]}
            value={lead}
            onChange={setLead}
          />
        </Field>
      </div>
    </Dialog>
  );
}
