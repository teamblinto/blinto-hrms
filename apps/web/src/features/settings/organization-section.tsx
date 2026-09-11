import { useState } from 'react';

import type { NamedOption, OrganizationSettings } from '@repo/types';

import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Input, Select } from '@/components/ui/input';
import { configurationApi } from '@/data/api';
import {
  useDepartments,
  useDesignations,
  useOrganizationSettings,
  useUpdateOrganizationSettings,
} from '@/data/queries';
import { useToast } from '@/components/ui/toast-context';
import { ApiError } from '@/lib/api-client';
import { cn } from '@/lib/cn';

import { SaveError, SettingsPanel } from './settings-shared';

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

export interface OrganizationSectionProps {
  /** `config:settings`: the name, the timezone, and the leave year. */
  canEditDetails: boolean;
  /** `config:organization`: the departments and job titles. */
  canEditStructure: boolean;
}

/**
 * Organisation-wide settings, plus the department and designation lists.
 *
 * Two gates on one tab, because they are two capabilities on the server: the organisation's
 * own details and the shape of it are handed out separately, and somebody may hold either
 * without the other. Both are an administrator's by default.
 */
export function OrganizationSection({
  canEditDetails,
  canEditStructure,
}: OrganizationSectionProps): React.JSX.Element {
  const settings = useOrganizationSettings();
  const update = useUpdateOrganizationSettings();
  const toast = useToast();
  const departments = useDepartments();
  const designations = useDesignations();
  const [form, setForm] = useState<Partial<OrganizationSettings> | null>(null);
  const [error, setError] = useState<string | null>(null);

  const current = settings.data;
  const draft = { ...current, ...form } as OrganizationSettings | undefined;

  function submit(event: React.FormEvent): void {
    event.preventDefault();

    if (!form) {
      return;
    }

    setError(null);
    update.mutate(form, {
      onError: (cause) => {
        const message =
          cause instanceof ApiError ? cause.message : 'Could not save those settings.';
        setError(message);
        toast.error('Settings not saved', { description: message });
      },
      onSuccess: () => {
        setForm(null);
        toast.success('Organisation settings saved');
      },
    });
  }

  return (
    <div className="flex flex-col gap-10">
      <SettingsPanel
        title="Organisation"
        description="The name on this system, the timezone every clock-in is interpreted in, and when the leave year begins."
        readOnlyNote={
          canEditDetails
            ? undefined
            : 'Only somebody who may edit the organisation’s details can change these.'
        }
      >
        {settings.isPending || !draft ? (
          <p role="status" className="py-8 text-center text-sm text-ink-400">
            Loading…
          </p>
        ) : (
          <form onSubmit={submit} className="flex flex-col gap-6">
            <div className="grid gap-5 sm:grid-cols-2">
              <Field label="Organisation name">
                {(props) => (
                  <Input
                    {...props}
                    value={draft.organizationName}
                    disabled={!canEditDetails}
                    maxLength={200}
                    onChange={(event) => setForm({ ...form, organizationName: event.target.value })}
                  />
                )}
              </Field>

              <Field
                label="Timezone"
                hint="Attendance is judged in this zone, so a change moves what counts as late."
              >
                {(props) => (
                  <Input
                    {...props}
                    value={draft.timezone}
                    disabled={!canEditDetails}
                    maxLength={64}
                    placeholder="Asia/Dhaka"
                    onChange={(event) => setForm({ ...form, timezone: event.target.value })}
                  />
                )}
              </Field>

              <Field
                label="Employee code prefix"
                hint="Codes already issued keep their prefix; this applies to the next one."
              >
                {(props) => (
                  <Input
                    {...props}
                    value={draft.employeeCodePrefix}
                    disabled={!canEditDetails}
                    maxLength={10}
                    onChange={(event) =>
                      setForm({ ...form, employeeCodePrefix: event.target.value })
                    }
                  />
                )}
              </Field>

              <Field
                label="Leave year starts"
                hint="Allocations are granted and balances reopened from this month."
              >
                {(props) => (
                  <Select
                    {...props}
                    value={String(draft.leaveYearStartMonth)}
                    disabled={!canEditDetails}
                    options={MONTHS.map((month, index) => ({
                      label: month,
                      value: String(index + 1),
                    }))}
                    onChange={(event) =>
                      setForm({ ...form, leaveYearStartMonth: Number(event.target.value) })
                    }
                  />
                )}
              </Field>
            </div>

            <SaveError message={error} />

            {canEditDetails ? (
              <div className="flex flex-wrap justify-end gap-3">
                <Button
                  variant="secondary"
                  type="button"
                  disabled={!form || update.isPending}
                  onClick={() => {
                    setForm(null);
                    setError(null);
                  }}
                >
                  Discard
                </Button>
                <Button type="submit" disabled={!form || update.isPending}>
                  {update.isPending ? 'Saving…' : 'Save changes'}
                </Button>
              </div>
            ) : null}
          </form>
        )}
      </SettingsPanel>

      <NamedOptionList
        title="Departments"
        description="Used by the directory filter, the employee forms, and department-scoped announcements."
        canEdit={canEditStructure}
        query={departments}
        onCreate={(name) => configurationApi.createDepartment(name)}
        onSetActive={(id, isActive) => configurationApi.updateDepartment(id, { isActive })}
      />

      <NamedOptionList
        title="Job titles"
        description="Offered when approving a new employee and shown beside their name."
        canEdit={canEditStructure}
        query={designations}
        onCreate={(name) => configurationApi.createDesignation(name)}
        onSetActive={(id, isActive) => configurationApi.updateDesignation(id, { isActive })}
      />
    </div>
  );
}

/**
 * A simple named list: add one, retire one, reinstate one.
 *
 * Departments and job titles are the same interaction with different words, so they share
 * this rather than being written twice and drifting. The mutations are passed in as functions
 * rather than being hooks of their own: the only thing that differs is which endpoint is
 * called, and a hook per list would be four hooks doing one job.
 */
function NamedOptionList({
  canEdit,
  description,
  onCreate,
  onSetActive,
  query,
  title,
}: {
  title: string;
  description: string;
  canEdit: boolean;
  query: { data?: NamedOption[]; isPending: boolean; refetch: () => unknown };
  onCreate: (name: string) => Promise<NamedOption>;
  onSetActive: (id: string, isActive: boolean) => Promise<NamedOption>;
}): React.JSX.Element {
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const items = query.data ?? [];

  async function run(action: () => Promise<unknown>): Promise<void> {
    setBusy(true);
    setError(null);

    try {
      await action();
      query.refetch();
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.message : 'Could not save that change.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <SettingsPanel title={title} description={description}>
      <SaveError message={error} />

      {query.isPending ? (
        <p role="status" className="text-sm text-ink-400">
          Loading…
        </p>
      ) : (
        <ul className="flex flex-wrap gap-2">
          {items.map((item) => (
            <li
              key={item.id}
              className={cn(
                'flex items-center gap-2 rounded-xl border border-line-300 bg-white px-3.5 py-2 text-sm',
                'transition-colors duration-150 hover:border-brand-200',
              )}
            >
              <span className={item.isActive ? 'text-ink-800' : 'text-ink-400 line-through'}>
                {item.name}
              </span>
              {canEdit ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void run(() => onSetActive(item.id, !item.isActive))}
                  className="text-xs font-semibold text-brand-600 transition-colors duration-150 hover:text-brand-700 disabled:text-ink-300"
                >
                  {item.isActive ? 'Retire' : 'Restore'}
                </button>
              ) : null}
            </li>
          ))}
          {items.length === 0 ? <li className="text-sm text-ink-400">None yet.</li> : null}
        </ul>
      )}

      {canEdit ? (
        <form
          className="flex flex-wrap items-end gap-3"
          onSubmit={(event) => {
            event.preventDefault();

            if (name.trim()) {
              void run(() => onCreate(name.trim())).then(() => setName(''));
            }
          }}
        >
          <Field label={`Add ${title.toLowerCase()}`} className="min-w-[220px] flex-1">
            {(props) => (
              <Input
                {...props}
                value={name}
                maxLength={100}
                onChange={(event) => setName(event.target.value)}
              />
            )}
          </Field>
          <Button type="submit" className="mb-0" disabled={busy || !name.trim()}>
            Add
          </Button>
        </form>
      ) : null}
    </SettingsPanel>
  );
}
