import type { PendingSignup } from '@repo/types';
import { type FormEvent, useState } from 'react';
import { useNavigate } from 'react-router-dom';

import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Field } from '@/components/ui/field';
import { Input, Select } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';
import {
  useApproveSignup,
  useDepartments,
  useDesignations,
  usePendingSignups,
  useRejectSignup,
} from '@/data/queries';
import { can } from '@/features/auth/permissions';
import { useCurrentUser } from '@/features/auth/session-context';
import { onboardingSetupPath } from '@/features/onboarding/setup-path';

import { assignableAccessLevels } from './access-levels';
import { EmploymentTypeFields } from './employment-type-fields';
import { useToast } from '@/components/ui/toast-context';
import { ApiError } from '@/lib/api-client';

/** "2h ago" is enough; the exact minute somebody signed up is never useful. */
function waitingFor(iso: string): string {
  const hours = Math.floor((Date.now() - new Date(iso).getTime()) / 3_600_000);

  if (hours < 1) return 'just now';
  if (hours < 24) return `${String(hours)}h ago`;

  return `${String(Math.floor(hours / 24))}d ago`;
}

/**
 * The signup queue and the dialogs that decide on one.
 *
 * Rendered only when there is something in it: an empty panel above the directory would
 * imply a step is outstanding when none is.
 */
export function SignupApprovals(): React.JSX.Element | null {
  const signups = usePendingSignups();
  const [approving, setApproving] = useState<PendingSignup | null>(null);
  const [rejecting, setRejecting] = useState<PendingSignup | null>(null);

  const items = signups.data ?? [];

  if (items.length === 0) {
    return null;
  }

  return (
    <>
      <Card className="overflow-hidden">
        {/*
          Tinted, unlike an ordinary card header: this panel only exists when somebody is
          waiting, so it should look like something to act on rather than a section label.
        */}
        <h2 className="flex items-center gap-2 border-b border-brand-100 bg-brand-50/60 px-6 py-4 font-display text-lg font-bold tracking-tight text-brand-800">
          <span aria-hidden="true" className="size-2 rounded-full bg-brand-500" />
          {`Waiting for approval (${String(items.length)})`}
        </h2>
        <ul className="divide-y divide-line-300">
          {items.map((signup) => (
            <li
              key={signup.id}
              className="flex flex-wrap items-center justify-between gap-4 px-6 py-4 transition-colors duration-150 hover:bg-surface-muted"
            >
              <div className="flex min-w-0 items-center gap-3">
                <Avatar name={signup.fullName} src={signup.avatarUrl ?? undefined} />
                <div className="min-w-0">
                  <p className="text-sm font-bold text-ink-800">{signup.fullName}</p>
                  <p className="text-xs text-ink-400">
                    {`${signup.email} · signed up ${waitingFor(signup.createdAt)}`}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    setRejecting(signup);
                  }}
                >
                  Reject
                </Button>
                <Button
                  size="sm"
                  onClick={() => {
                    setApproving(signup);
                  }}
                >
                  Approve
                </Button>
              </div>
            </li>
          ))}
        </ul>
      </Card>

      {/* Mounted only while open, and keyed, so each dialog starts from a clean form. */}
      {approving ? (
        <ApproveDialog
          key={approving.id}
          signup={approving}
          onClose={() => {
            setApproving(null);
          }}
        />
      ) : null}

      {rejecting ? (
        <RejectDialog
          key={rejecting.id}
          signup={rejecting}
          onClose={() => {
            setRejecting(null);
          }}
        />
      ) : null}
    </>
  );
}

interface DialogProps {
  signup: PendingSignup;
  onClose: () => void;
}

function ApproveDialog({ signup, onClose }: DialogProps): React.JSX.Element {
  /*
   * The levels this approver may grant, which is not the same for everyone.
   *
   * An administrator sees all three; HR sees HR and Employee, because HR administers
   * people up to its own level and no further. The server checks the same rule, so this
   * only avoids offering a choice that would come back refused.
   */
  const viewer = useCurrentUser();
  const accessLevels = assignableAccessLevels(viewer.role);
  const navigate = useNavigate();
  const departments = useDepartments();
  const designations = useDesignations();
  const approve = useApproveSignup();
  const toast = useToast();
  const [error, setError] = useState<string | null>(null);
  const [joinedOn, setJoinedOn] = useState('');

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const read = (name: string): string => {
      const value = form.get(name);

      return typeof value === 'string' ? value.trim() : '';
    };

    setError(null);

    try {
      const approved = await approve.mutateAsync({
        id: signup.id,
        // An empty select means "not decided yet" rather than "cleared". The account works
        // without a department or a job title; both can be filled in from the directory
        // afterwards. The joining date is the exception -- earned leave counts from it, so the
        // field is required and the server refuses an approval without one.
        employeeId: read('employeeId'),
        employeeTypeId: read('employeeTypeId'),
        ...(read('employmentDurationMonths')
          ? { employmentDurationMonths: Number(read('employmentDurationMonths')) }
          : {}),
        // Set only when HR recorded a probation that has already ended. Omitted rather than
        // nulled: on a new record there is nothing to take back.
        ...(read('employmentPeriodEndDate')
          ? { employmentPeriodEndDate: read('employmentPeriodEndDate') }
          : {}),
        role: (read('role') || 'EMPLOYEE') as 'ADMIN' | 'HR' | 'EMPLOYEE',
        departmentId: read('departmentId') || null,
        designationId: read('designationId') || null,
        joinedOn: read('joinedOn'),
      });
      onClose();
      // The row leaves the queue on success, which alone does not say whether the account was
      // admitted or the request simply vanished.
      toast.success(`${signup.fullName} approved`, {
        description: 'They have an employee code and can sign in now.',
      });
      // On to their onboarding: manager, documents, gift. Only for whoever may set it up.
      if (can(viewer, 'user:update:any')) {
        void navigate(onboardingSetupPath(approved.id));
      }
    } catch (cause) {
      const message = cause instanceof ApiError ? cause.message : 'Could not approve this signup.';
      setError(message);
      toast.error('Not approved', { description: message });
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={`Approve ${signup.fullName}`}
      description={`${signup.email} — they can sign in as soon as this is saved.`}
      size="md"
    >
      <form
        onSubmit={(event) => void handleSubmit(event)}
        className="flex flex-col gap-6 p-4 sm:p-6"
      >
        {error ? (
          <p role="alert" className="rounded-lg bg-danger-50 px-4 py-3 text-base text-danger-700">
            {error}
          </p>
        ) : null}

        <Field
          label="Employee ID"
          required
          hint="The company's own ID for this person. Shown everywhere in the app, and it has to be unique."
        >
          {(props) => (
            <Input {...props} required name="employeeId" maxLength={30} placeholder="EMP-1042" />
          )}
        </Field>

        <Field
          label="Access level"
          hint={
            accessLevels.length > 1
              ? 'What the account may do. Not the job title — that is the field below.'
              : 'What the account may do.'
          }
        >
          {(props) => (
            <Select
              {...props}
              name="role"
              options={accessLevels.map(({ value, label }) => ({ value, label }))}
              defaultValue="EMPLOYEE"
            />
          )}
        </Field>

        <div className="grid gap-6 md:grid-cols-2">
          <Field label="Department">
            {(props) => (
              <Select
                {...props}
                name="departmentId"
                options={(departments.data ?? []).map((option) => ({
                  label: option.name,
                  value: option.id,
                }))}
                placeholder="Select department"
              />
            )}
          </Field>
          <Field label="Job Title">
            {(props) => (
              <Select
                {...props}
                name="designationId"
                options={(designations.data ?? []).map((option) => ({
                  label: option.name,
                  value: option.id,
                }))}
                placeholder="Select job title"
              />
            )}
          </Field>
        </div>

        <Field
          label="Joining Date"
          required
          hint="When they started. Probation is measured from it, and annual leave counts from the date probation ended."
        >
          {(props) => (
            <Input
              {...props}
              required
              name="joinedOn"
              type="date"
              value={joinedOn}
              onChange={(event) => setJoinedOn(event.target.value)}
            />
          )}
        </Field>

        <EmploymentTypeFields joinedOn={joinedOn} />

        <div className="flex flex-wrap justify-end gap-4">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={approve.isPending}>
            {approve.isPending ? 'Approving…' : 'Approve & create account'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function RejectDialog({ signup, onClose }: DialogProps): React.JSX.Element {
  const reject = useRejectSignup();
  const toast = useToast();
  const [error, setError] = useState<string | null>(null);

  async function handleReject(): Promise<void> {
    setError(null);

    try {
      await reject.mutateAsync(signup.id);
      onClose();
      // Worth being blunt about: rejection deletes the account outright, so this is the only
      // confirmation there will ever be that it happened.
      toast.success(`${signup.fullName} rejected`, {
        description: 'The account has been deleted. They can sign up again if that was wrong.',
      });
    } catch (cause) {
      const message = cause instanceof ApiError ? cause.message : 'Could not reject this signup.';
      setError(message);
      toast.error('Not rejected', { description: message });
    }
  }

  return (
    <Modal open onClose={onClose} title={`Reject ${signup.fullName}?`} description={signup.email}>
      <div className="flex flex-col gap-6 p-4 sm:p-6">
        {error ? (
          <p role="alert" className="rounded-lg bg-danger-50 px-4 py-3 text-base text-danger-700">
            {error}
          </p>
        ) : null}

        <p className="text-base text-ink-500">
          The signup is deleted outright. Signing in with Google again would simply put them back in
          this queue, so this is not a way to block somebody permanently.
        </p>

        <div className="flex flex-wrap justify-end gap-4">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="danger" disabled={reject.isPending} onClick={() => void handleReject()}>
            {reject.isPending ? 'Rejecting…' : 'Reject and delete'}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
