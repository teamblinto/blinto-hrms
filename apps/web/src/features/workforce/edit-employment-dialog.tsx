import type { AuthenticatedUser } from '@repo/types';
import { type FormEvent, useState } from 'react';

import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Input, Select } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';
import { useToast } from '@/components/ui/toast-context';
import { useDepartments, useDesignations, useUpdateEmployeeDetails } from '@/data/queries';
import { ApiError } from '@/lib/api-client';

import { EmploymentTypeFields } from './employment-type-fields';

export interface EditEmploymentDialogProps {
  person: AuthenticatedUser;
  onClose: () => void;
}

/**
 * The four employment facts HR owns, on somebody else's record.
 *
 * Deliberately not on the profile page, which is self-service. These describe the employment
 * rather than the person: the department and job title are how the organisation is arranged,
 * the employee ID is the company's own record of who somebody is, and the joining date
 * decides an entitlement -- earned leave counts office working days from it. The API refuses
 * every one of them on the self-service route, so this dialog is the only way they change.
 *
 * It exists because there was no way at all to correct them after onboarding. An employee
 * whose department was left blank, or whose joining date was mistyped, could only be fixed by
 * removing and recreating the account -- which would have taken their attendance and leave
 * history with it.
 */
export function EditEmploymentDialog({
  person,
  onClose,
}: EditEmploymentDialogProps): React.JSX.Element {
  const update = useUpdateEmployeeDetails();
  const departments = useDepartments();
  const designations = useDesignations();
  const toast = useToast();
  const [error, setError] = useState<string | null>(null);
  const [joinedOn, setJoinedOn] = useState(person.joinedOn ?? '');

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const read = (name: string): string => {
      const value = form.get(name);

      return typeof value === 'string' ? value.trim() : '';
    };

    setError(null);

    try {
      await update.mutateAsync({
        id: person.id,
        employeeId: read('employeeId'),
        employeeTypeId: read('employeeTypeId'),
        ...(read('employmentDurationMonths')
          ? { employmentDurationMonths: Number(read('employmentDurationMonths')) }
          : {}),
        /*
         * Null rather than omitted when empty, for the same reason the department is: an
         * empty field here is a statement, not a refusal to answer. It says this person
         * served no qualifying period, which puts annual leave back on their joining date --
         * and it is the only way to take back a probation date entered by mistake.
         *
         * Harmless on a type that derives its own period: the server reads this only where
         * there is no duration to derive from, so the two can never disagree.
         */
        employmentPeriodEndDate: read('employmentPeriodEndDate') || null,
        joinedOn: read('joinedOn'),
        /*
         * Null rather than omitted when the select is empty, because here an empty choice is
         * a deliberate one: HR is clearing the department, not declining to say. Omitting it
         * would silently leave the old value in place and the form would appear not to work.
         */
        departmentId: read('departmentId') || null,
        designationId: read('designationId') || null,
      });

      onClose();
      toast.success(`${person.fullName} updated`, {
        description: 'Employment details saved.',
      });
    } catch (cause) {
      const message = cause instanceof ApiError ? cause.message : 'Could not save those changes.';
      setError(message);
      toast.error('Not saved', { description: message });
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={`Edit ${person.fullName}`}
      description="Employment details. Only HR and administrators can change these."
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
            <Input
              {...props}
              required
              name="employeeId"
              maxLength={30}
              placeholder="EMP-1042"
              defaultValue={person.employeeId ?? ''}
            />
          )}
        </Field>

        <div className="grid gap-6 md:grid-cols-2">
          <Field label="Department">
            {(props) => (
              <Select
                {...props}
                name="departmentId"
                defaultValue={person.departmentId ?? ''}
                options={(departments.data ?? []).map((option) => ({
                  label: option.name,
                  value: option.id,
                }))}
                placeholder="No department"
              />
            )}
          </Field>
          <Field label="Job Title">
            {(props) => (
              <Select
                {...props}
                name="designationId"
                defaultValue={person.designationId ?? ''}
                options={(designations.data ?? []).map((option) => ({
                  label: option.name,
                  value: option.id,
                }))}
                placeholder="No job title"
              />
            )}
          </Field>
        </div>

        <Field
          label="Joining Date"
          required
          hint="When they started. Probation is measured from it, and annual leave counts from the date probation ended. Changing it recalculates the entitlement on the next pass."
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

        <EmploymentTypeFields
          defaultTypeId={person.employeeTypeId}
          defaultDurationMonths={person.employmentDurationMonths}
          defaultPeriodEndDate={person.employmentPeriodEndDate}
          joinedOn={joinedOn}
        />

        <div className="flex flex-wrap justify-end gap-4">
          <Button variant="secondary" onClick={onClose} disabled={update.isPending}>
            Cancel
          </Button>
          <Button type="submit" disabled={update.isPending}>
            {update.isPending ? 'Saving…' : 'Save changes'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
