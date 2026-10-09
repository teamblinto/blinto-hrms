import { type FormEvent, useState } from 'react';
import { useNavigate } from 'react-router-dom';

import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Input, Select } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';
import { useToast } from '@/components/ui/toast-context';
import { useCreateEmployee, useDepartments, useDesignations } from '@/data/queries';
import { can } from '@/features/auth/permissions';
import { useCurrentUser } from '@/features/auth/session-context';
import { onboardingSetupPath } from '@/features/onboarding/setup-path';
import { ApiError } from '@/lib/api-client';

import { assignableAccessLevels } from './access-levels';
import { EmploymentTypeFields } from './employment-type-fields';

export interface AddEmployeeDialogProps {
  onClose: () => void;
}

/**
 * Onboards somebody who has not signed up yet.
 *
 * The mirror of the approvals queue. There, a person arrives with a Google identity and HR
 * decides whether to admit them; here HR enters the person first and the Google identity
 * attaches itself when they sign in, matched on the address. Both end at the same place: an
 * active account with an employee code.
 *
 * Which is why the address is the one field that has to be exactly right, and the form says
 * so. Everything else can be corrected from the directory afterwards; an address that is not
 * the one their Google account uses means the sign-in creates a *second*, pending account
 * instead of finding this one.
 *
 * There is no password field and no photo upload, because neither exists in this product:
 * Google supplies the credential and the picture, and both arrive on that first sign-in.
 */
export function AddEmployeeDialog({ onClose }: AddEmployeeDialogProps): React.JSX.Element {
  const currentUser = useCurrentUser();
  const navigate = useNavigate();
  const create = useCreateEmployee();
  const departments = useDepartments();
  const designations = useDesignations();
  const toast = useToast();
  const [error, setError] = useState<string | null>(null);
  // Tracked so the duration field can show the period end as it is typed.
  const [joinedOn, setJoinedOn] = useState('');

  const accessLevels = assignableAccessLevels(currentUser.role);

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const read = (name: string): string => {
      const value = form.get(name);

      return typeof value === 'string' ? value.trim() : '';
    };

    setError(null);

    try {
      const employee = await create.mutateAsync({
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
        firstName: read('firstName'),
        lastName: read('lastName'),
        email: read('email').toLowerCase(),
        joinedOn: read('joinedOn'),
        role: (read('role') || 'EMPLOYEE') as 'ADMIN' | 'HR' | 'EMPLOYEE',
        // Omitted rather than sent empty: the API treats an absent field as "not decided
        // yet", and these three genuinely can be filled in from the directory later.
        ...(read('phone') ? { phone: read('phone') } : {}),
        ...(read('departmentId') ? { departmentId: read('departmentId') } : {}),
        ...(read('designationId') ? { designationId: read('designationId') } : {}),
      });

      onClose();
      toast.success(`${employee.fullName} onboarded`, {
        description: `${employee.employeeId ?? 'Employee'} — they can sign in with Google using ${employee.email} now.`,
      });
      // On to their onboarding: manager, documents, gift. Only for whoever may set it up.
      if (can(currentUser, 'user:update:any')) {
        void navigate(onboardingSetupPath(employee.id));
      }
    } catch (cause) {
      const message =
        cause instanceof ApiError ? cause.message : 'Could not onboard this employee.';
      setError(message);
      toast.error('Not onboarded', { description: message });
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title="Onboard an employee"
      description="Creates the account now. They sign in with Google — no password is set, and their photo arrives on first sign-in."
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

        <div className="grid gap-6 md:grid-cols-2">
          <Field label="First name" required>
            {(props) => (
              <Input {...props} required name="firstName" maxLength={100} placeholder="Imran" />
            )}
          </Field>
          <Field label="Last name" required>
            {(props) => (
              <Input {...props} required name="lastName" maxLength={100} placeholder="Hossain" />
            )}
          </Field>
        </div>

        <Field
          label="Work email"
          required
          hint="Must be the address their Google account uses — that is what links the two on first sign-in."
        >
          {(props) => (
            <Input
              {...props}
              required
              name="email"
              type="email"
              maxLength={255}
              placeholder="imran.hossain@blinto.co"
            />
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

        <EmploymentTypeFields joinedOn={joinedOn} />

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

        <div className="grid gap-6 md:grid-cols-2">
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
          <Field label="Phone">
            {(props) => (
              <Input {...props} name="phone" maxLength={30} placeholder="+880 1700 000001" />
            )}
          </Field>
        </div>

        <div className="flex flex-wrap justify-end gap-4">
          <Button variant="secondary" onClick={onClose} disabled={create.isPending}>
            Cancel
          </Button>
          <Button type="submit" disabled={create.isPending}>
            {create.isPending ? 'Onboarding…' : 'Onboard employee'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
