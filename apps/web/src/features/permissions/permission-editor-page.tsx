import { PERMISSION_MODULES } from '@repo/types';
import { useId, useState } from 'react';
import { generatePath, useNavigate, useParams } from 'react-router-dom';

import { ROUTES } from '@/app/navigation';
import { Avatar } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Breadcrumbs } from '@/components/ui/breadcrumbs';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EnumBadge } from '@/components/ui/enum-badge';
import { PageHeader, SectionHeading } from '@/components/ui/page-header';
import { EmptyState } from '@/components/ui/states';
import { Switch } from '@/components/ui/switch';
import { useToast } from '@/components/ui/toast-context';
import { useEmployee, useEmployeePermissions, useSetEmployeePermissions } from '@/data/queries';
import { useCurrentUser } from '@/features/auth/session-context';
import { ApiError } from '@/lib/api-client';
import { cn } from '@/lib/cn';

import {
  changesFor,
  type Draft,
  resetChanges,
  switchException,
  switchIsDefault,
  switchState,
} from './permission-draft';

const ALL_SWITCHES = PERMISSION_MODULES.flatMap((module) => module.switches);

/**
 * One person's switches.
 *
 * Every grantable capability, grouped by module, each drawn as what it means for this
 * person right now: on or off, and whether that is the role's default or a decision
 * somebody made. Flipping a switch changes nothing until Save, so an administrator can
 * work through a page of them and land one request -- and can put the page back with
 * Discard if they change their mind halfway.
 *
 * Two people cannot be edited here, and the page says why rather than hiding: an
 * administrator holds everything and is changed by changing their level, and the signed-in
 * person cannot edit themself. The server refuses both; the switches are simply locked so
 * the refusal is never met.
 */
export function PermissionEditorPage(): React.JSX.Element {
  const { userId = '' } = useParams();
  const me = useCurrentUser();
  const navigate = useNavigate();
  const toast = useToast();
  const employee = useEmployee(userId);
  const permissions = useEmployeePermissions(userId);
  const save = useSetEmployeePermissions();
  const [draft, setDraft] = useState<Draft>(new Map());

  if (employee.isPending || permissions.isPending) {
    return (
      <p role="status" className="py-16 text-center text-sm text-ink-400">
        Loading…
      </p>
    );
  }

  if (!employee.data || !permissions.data) {
    return (
      <>
        <Breadcrumbs
          items={[{ label: 'Permissions', to: ROUTES.permissions }, { label: 'Person' }]}
        />
        <EmptyState
          title="Employee not found"
          description="This person may have been removed, or the link may be wrong."
        />
      </>
    );
  }

  const person = employee.data;
  const current = permissions.data;
  const isAdmin = current.role === 'ADMIN';
  const isSelf = person.id === me.id;
  const locked = isAdmin || isSelf;
  const dirty = draft.size > 0;
  const customised = current.overrides.length;

  function flip(switchId: string, on: boolean): void {
    setDraft((previous) => {
      const next = new Map(previous);
      const stored = ALL_SWITCHES.find((item) => item.id === switchId);

      // Flipped back to what is saved: no longer a change, rather than a change to the same.
      if (stored && switchState(current, new Map(), stored) === on) {
        next.delete(switchId);
      } else {
        next.set(switchId, on);
      }

      return next;
    });
  }

  function submit(changes: ReturnType<typeof changesFor>, done: string): void {
    save.mutate(
      { id: person.id, changes },
      {
        onSuccess: () => {
          setDraft(new Map());
          toast.success(done, { description: 'Applies the next time they load a page.' });
        },
        onError: (error) => {
          toast.error('Could not save permissions', {
            description:
              error instanceof ApiError ? error.message : 'Please check your connection and retry.',
          });
        },
      },
    );
  }

  return (
    <>
      <Breadcrumbs
        items={[{ label: 'Permissions', to: ROUTES.permissions }, { label: person.fullName }]}
      />

      <PageHeader
        title={person.fullName}
        description={
          isAdmin
            ? 'An administrator holds every permission. To change that, change their access level.'
            : isSelf
              ? 'You cannot change your own permissions; another administrator can.'
              : 'Grant or take away modules on top of what their access level gives by default.'
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="secondary"
              onClick={() =>
                void navigate(generatePath(ROUTES.workforceMember, { userId: person.id }))
              }
            >
              View profile
            </Button>
            {!locked && customised > 0 ? (
              <Button
                variant="secondary"
                disabled={save.isPending}
                onClick={() => {
                  submit(resetChanges(current), `${person.fullName} is back on the defaults`);
                }}
              >
                Reset to defaults
              </Button>
            ) : null}
          </div>
        }
      />

      <Card className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
        <div className="flex items-center gap-4">
          <Avatar name={person.fullName} src={person.avatarUrl ?? undefined} size={48} />
          <div className="min-w-0">
            <p className="text-base font-bold text-ink-800">{person.fullName}</p>
            <p className="text-sm text-ink-400">{person.designation ?? person.email}</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-sm text-ink-500">
          <span>Access level</span>
          <EnumBadge value={current.role} />
          <span className="text-ink-300">·</span>
          <span>
            {customised === 0
              ? 'On the defaults'
              : `${String(customised)} ${customised === 1 ? 'exception' : 'exceptions'} to them`}
          </span>
        </div>
      </Card>

      <div className="grid gap-5 sm:gap-6 xl:grid-cols-2">
        {PERMISSION_MODULES.map((module) => (
          <Card key={module.id} className="p-5 sm:p-6">
            <SectionHeading title={module.label} description={module.description} />
            <ul className="mt-4 flex flex-col divide-y divide-line-200">
              {module.switches.map((item) => (
                <SwitchRow
                  key={item.id}
                  label={item.label}
                  description={item.description}
                  on={isAdmin || switchState(current, draft, item)}
                  pending={draft.has(item.id)}
                  isDefault={switchIsDefault(current.role, item)}
                  exception={isAdmin ? null : switchException(current, item)}
                  locked={locked}
                  onChange={(on) => {
                    flip(item.id, on);
                  }}
                />
              ))}
            </ul>
          </Card>
        ))}
      </div>

      {dirty ? (
        <div
          role="region"
          aria-label="Unsaved permission changes"
          className="sticky bottom-4 z-10 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line-300 bg-white px-5 py-4 shadow-panel"
        >
          <p className="text-sm font-medium text-ink-700">
            {`${String(draft.size)} ${draft.size === 1 ? 'switch' : 'switches'} changed`}
          </p>
          <div className="flex items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              disabled={save.isPending}
              onClick={() => {
                setDraft(new Map());
              }}
            >
              Discard
            </Button>
            <Button
              size="sm"
              disabled={save.isPending}
              onClick={() => {
                submit(changesFor(current, draft, ALL_SWITCHES), 'Permissions saved');
              }}
            >
              {save.isPending ? 'Saving…' : 'Save changes'}
            </Button>
          </div>
        </div>
      ) : null}
    </>
  );
}

interface SwitchRowProps {
  label: string;
  description: string;
  on: boolean;
  /** Flipped in the draft and not yet saved. */
  pending: boolean;
  /** Whether the role's defaults alone would switch it on. */
  isDefault: boolean;
  /** The stored decision, if somebody made one. */
  exception: 'granted' | 'revoked' | null;
  locked: boolean;
  onChange: (on: boolean) => void;
}

function SwitchRow({
  description,
  exception,
  isDefault,
  label,
  locked,
  on,
  onChange,
  pending,
}: SwitchRowProps): React.JSX.Element {
  const descriptionId = useId();

  return (
    <li className="flex items-start justify-between gap-4 py-3.5 first:pt-0 last:pb-0">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <span className={cn('text-sm font-semibold', locked ? 'text-ink-500' : 'text-ink-800')}>
            {label}
          </span>
          {pending ? (
            <Badge tone="brand">Unsaved</Badge>
          ) : exception === 'granted' ? (
            <Badge tone="success">Granted</Badge>
          ) : exception === 'revoked' ? (
            <Badge tone="warning">Revoked</Badge>
          ) : (
            // "Default" only when the role gives it, otherwise the row says nothing: a
            // capability the role never had and nobody granted is simply off.
            isDefault && <Badge tone="neutral">Default</Badge>
          )}
        </div>
        <p id={descriptionId} className="mt-0.5 text-xs leading-relaxed text-ink-400">
          {description}
        </p>
      </div>
      <Switch
        label={label}
        describedBy={descriptionId}
        checked={on}
        disabled={locked}
        onChange={onChange}
        className="mt-0.5"
      />
    </li>
  );
}
