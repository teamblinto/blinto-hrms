import type { OnboardingSetup } from '@repo/types';
import { useId } from 'react';

import { Field, Input } from '@/design/field';
import { Select } from '@/design/select';
import { useDepartments } from '@/features/people';

export interface Job {
  name: string;
  departmentId: string;
  jobTitle: string;
}
export type JobErrors = Partial<Record<keyof Job, string>>;

/** The name, department and job title of a template or an HR checklist. */
export function JobFields({
  value,
  errors,
  onChange,
  nameLabel,
  namePlaceholder,
  jobPlaceholder,
  setup,
}: {
  value: Job;
  errors: JobErrors;
  onChange: (v: Job, field: keyof Job) => void;
  nameLabel: string;
  namePlaceholder: string;
  jobPlaceholder: string;
  setup: OnboardingSetup;
}): React.JSX.Element {
  const jobs = useId();
  const { data: departments = [] } = useDepartments();

  return (
    <>
      <Field label={nameLabel} full error={errors.name}>
        <Input
          required
          maxLength={60}
          placeholder={namePlaceholder}
          value={value.name}
          onChange={(e) => {
            onChange({ ...value, name: e.currentTarget.value }, 'name');
          }}
        />
      </Field>
      <Field label="Department" error={errors.departmentId}>
        <Select
          options={[
            { value: 'ALL', label: 'All departments' },
            ...departments.map((d) => ({ value: d.id, label: d.name })),
          ]}
          value={value.departmentId || 'ALL'}
          onChange={(v) => {
            onChange({ ...value, departmentId: v === 'ALL' ? '' : v }, 'departmentId');
          }}
        />
      </Field>
      <Field label="Job title" optional error={errors.jobTitle}>
        <Input
          list={jobs}
          autoComplete="off"
          maxLength={80}
          placeholder={jobPlaceholder}
          value={value.jobTitle}
          onChange={(e) => {
            onChange({ ...value, jobTitle: e.currentTarget.value }, 'jobTitle');
          }}
        />
      </Field>
      <datalist id={jobs}>
        {setup.jobTitles.map((j) => (
          <option key={j} value={j} />
        ))}
      </datalist>
    </>
  );
}
