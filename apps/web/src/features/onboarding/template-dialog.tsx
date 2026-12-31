import type { OnboardingSetup, OnboardingTemplate } from '@repo/types';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';

import type { DialogRouteProps } from '@/app/dialog-url';
import { Button } from '@/design/button';
import { Dialog } from '@/design/dialog';
import { Field } from '@/design/field';
import { MESSAGES } from '@/design/messages';
import { Select } from '@/design/select';
import { useToast } from '@/design/toast-context';
import { ApiError, errorText } from '@/lib/api-client';
import { runSave } from '@/lib/run-save';

import { useOnboardingSetup, useSaveTemplate } from './api';
import { type Job, type JobErrors, JobFields } from './job-fields';

/** "New template" and "Edit template" (`tpl`, onboarding.js). */
export default function TemplateDialog({
  params,
  onClose,
}: DialogRouteProps): React.JSX.Element | null {
  const id = params.get('id');
  const { data: setup } = useOnboardingSetup();
  const t = setup?.templates.find((x) => x.id === id);
  if (!setup || (id && !t)) return null;

  return <TemplateForm setup={setup} t={t} onClose={onClose} />;
}

function TemplateForm({
  setup,
  t,
  onClose,
}: {
  setup: OnboardingSetup;
  t: OnboardingTemplate | undefined;
  onClose: () => void;
}): React.JSX.Element {
  const toast = useToast();
  const navigate = useNavigate();
  const save = useSaveTemplate(t?.id ?? null);
  const [job, setJob] = useState<Job>({
    name: t?.name ?? '',
    departmentId: t?.departmentId ?? '',
    jobTitle: t?.jobTitle ?? '',
  });
  const [copy, setCopy] = useState('none');
  const [errors, setErrors] = useState<JobErrors>({});

  return (
    <Dialog
      title={t ? 'Edit template' : 'New template'}
      onClose={onClose}
      onSubmit={() => {
        if (!job.name.trim()) {
          setErrors({ name: MESSAGES.required });
          return;
        }
        runSave(
          save,
          {
            name: job.name.trim(),
            departmentId: job.departmentId || null,
            jobTitle: job.jobTitle.trim() || null,
            ...(t ? {} : { copyFromId: copy === 'none' ? null : copy }),
          },
          {
            onSuccess: ({ id }) => {
              toast(t ? 'Template saved' : 'Template created');
              if (t) onClose();
              else void navigate(`/onboarding/templates/${id}`);
            },
            onError: (cause) => {
              const e = cause instanceof ApiError ? cause : null;
              const next: JobErrors = {
                name: e?.fieldError('name'),
                departmentId: e?.fieldError('departmentId'),
                jobTitle: e?.fieldError('jobTitle'),
              };
              setErrors(next);
              if (!Object.values(next).some(Boolean)) toast(errorText(cause));
            },
          },
        );
      }}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button cls="pri" type="submit" disabled={save.isPending}>
            {t ? 'Save template' : 'Create template'}
          </Button>
        </>
      }
    >
      <div className="form">
        <JobFields
          setup={setup}
          value={job}
          errors={errors}
          nameLabel="Template name"
          namePlaceholder="e.g. Sales onboarding"
          jobPlaceholder="e.g. QA Engineer"
          onChange={(v, field) => {
            setJob(v);
            setErrors((x) => ({ ...x, [field]: undefined }));
          }}
        />
        {t ? null : (
          <Field label="Copy tasks from" optional full>
            <Select
              options={[
                { value: 'none', label: 'Start empty' },
                ...setup.templates.map((x) => ({ value: x.id, label: x.name })),
              ]}
              value={copy}
              onChange={setCopy}
            />
          </Field>
        )}
      </div>
    </Dialog>
  );
}
