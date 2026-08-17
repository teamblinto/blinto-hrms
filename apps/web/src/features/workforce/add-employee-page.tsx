import { type FormEvent, useState } from 'react';
import { useNavigate } from 'react-router-dom';

import userIcon from '@/assets/icons/user.svg';
import { ROUTES } from '@/app/navigation';
import { Breadcrumbs } from '@/components/ui/breadcrumbs';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Icon } from '@/components/ui/icon';
import { Input, Select } from '@/components/ui/input';
import { DEPARTMENT_OPTIONS, ROLE_OPTIONS } from '@/data/fixtures';

const DEPARTMENTS = DEPARTMENT_OPTIONS.filter((option) => option.value !== 'all');

export function AddEmployeePage(): React.JSX.Element {
  const navigate = useNavigate();
  const [role, setRole] = useState('');
  const [department, setDepartment] = useState('');

  function handleSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    void navigate(ROUTES.workforce);
  }

  return (
    <>
      <Breadcrumbs
        items={[{ label: 'Workforce', to: ROUTES.workforce }, { label: 'Add New Employee' }]}
      />

      <form onSubmit={handleSubmit} className="flex flex-col gap-8">
        <header className="flex items-start gap-4 border-b border-line-300 pb-6">
          <span className="flex size-12 shrink-0 items-center justify-center rounded-lg bg-brand-50">
            <Icon src={userIcon} size={24} />
          </span>
          <div>
            <h1 className="font-display text-2xl font-bold text-ink-800">Add New Employee</h1>
            <p className="mt-1 text-base text-ink-400">
              Reach your workforce instantly with priority updates.
            </p>
          </div>
        </header>

        <Field label="Employee Name">
          {(props) => (
            <Input {...props} required placeholder="e.g., Annual Strategy Keynote - Q4 2024" />
          )}
        </Field>

        <Field label="Email">
          {(props) => (
            <Input
              {...props}
              type="email"
              required
              autoComplete="email"
              placeholder="e.g., Annual Strategy Keynote - Q4 2024"
            />
          )}
        </Field>

        <Field label="Phone Number">
          {(props) => (
            <Input
              {...props}
              type="tel"
              autoComplete="tel"
              placeholder="e.g., Annual Strategy Keynote - Q4 2024"
            />
          )}
        </Field>

        <div className="grid gap-8 md:grid-cols-2">
          <Field label="Role">
            {(props) => (
              <Select
                {...props}
                required
                options={ROLE_OPTIONS}
                placeholder="Select role"
                value={role}
                onChange={(event) => setRole(event.target.value)}
              />
            )}
          </Field>
          <Field label="Department">
            {(props) => (
              <Select
                {...props}
                required
                options={DEPARTMENTS}
                placeholder="Select depeartment"
                value={department}
                onChange={(event) => setDepartment(event.target.value)}
              />
            )}
          </Field>
        </div>

        <div className="flex flex-wrap justify-end gap-4">
          <Button variant="secondary" onClick={() => void navigate(ROUTES.workforce)}>
            Cancel
          </Button>
          <Button type="submit">Add Employee</Button>
        </div>
      </form>
    </>
  );
}
