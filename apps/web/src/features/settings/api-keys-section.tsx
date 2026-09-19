import type { ApiKey, CreatedApiKey, Permission } from '@repo/types';
import { API_KEY_PERMISSIONS } from '@repo/types';
import { useState } from 'react';

import { Badge, type BadgeTone, Tag } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';
import { Switch } from '@/components/ui/switch';
import { useToast } from '@/components/ui/toast-context';
import { useApiKeys, useCreateApiKey, useRevokeApiKey } from '@/data/queries';
import { useCurrentUser } from '@/features/auth/session-context';
import { can } from '@/features/auth/permissions';
import { ApiError } from '@/lib/api-client';
import { formatInstantDateTime, formatMediumDate } from '@/lib/format';

import { SaveError, SettingsPanel } from './settings-shared';

/**
 * What each capability a key may carry means to the person minting one.
 *
 * Worded for the question they are answering -- "what should this system be able to read"
 * -- rather than repeating the permission editor's labels, which describe what a colleague
 * may do. The list is the server's allowlist; a capability missing here would still be
 * refused there, so this cannot widen anything.
 */
const CAPABILITY_LABELS: Record<string, { label: string; description: string }> = {
  'attendance:read:any': {
    label: 'Attendance history and scores',
    description: 'Every employee’s daily attendance and the monthly attendance score.',
  },
  'attendance:late-report': {
    label: 'Late arrivals',
    description: 'Who arrived late today, and the monthly late report.',
  },
  'attendance:board': {
    label: 'Workforce board',
    description: 'Who is clocked in, out, or on leave right now.',
  },
  'leave:read:any': {
    label: 'Leave requests, balances and scores',
    description: 'Every employee’s leave history, balances, and the monthly leave score.',
  },
  'user:list': {
    label: 'Employee directory',
    description: 'The list of employees, with department and designation.',
  },
  'user:read:any': {
    label: 'Employee profiles',
    description: 'One employee’s full profile by id.',
  },
  'audit:read': {
    label: 'Audit log',
    description: 'The record of who changed what.',
  },
};

function labelFor(permission: Permission): string {
  return CAPABILITY_LABELS[permission]?.label ?? permission;
}

type KeyState = 'active' | 'expired' | 'revoked';

function stateOf(key: ApiKey): KeyState {
  if (key.revokedAt) {
    return 'revoked';
  }

  return key.expiresAt && new Date(key.expiresAt).getTime() <= Date.now() ? 'expired' : 'active';
}

const STATE_TONE: Record<KeyState, BadgeTone> = {
  active: 'success',
  expired: 'warning',
  revoked: 'neutral',
};

const STATE_LABEL: Record<KeyState, string> = {
  active: 'Active',
  expired: 'Expired',
  revoked: 'Revoked',
};

/**
 * Keys for other systems that read from HRMS.
 *
 * Shown only to somebody who may manage keys, unlike the other settings tabs: the list itself
 * names what each integration can read, and the server refuses it to anybody else anyway, so
 * a read-only view would be an error message with a heading.
 */
export function ApiKeysSection(): React.JSX.Element {
  const keys = useApiKeys();
  const [creating, setCreating] = useState(false);
  const [revoking, setRevoking] = useState<ApiKey | null>(null);

  const items = keys.data ?? [];
  const live = items.filter((key) => stateOf(key) === 'active').length;

  return (
    <SettingsPanel
      title="API keys"
      description="A key lets another system read from HRMS without a person signing in. Each key carries only the capabilities you give it, all read-only, and is shown once when created."
      action={
        <Button className="rounded-lg" onClick={() => setCreating(true)}>
          Create key
        </Button>
      }
    >
      {keys.isPending ? (
        <p role="status" className="py-8 text-center text-sm text-ink-400">
          Loading…
        </p>
      ) : keys.isError ? (
        <SaveError message="Could not load the API keys." />
      ) : items.length === 0 ? (
        <p className="py-8 text-center text-sm text-ink-400">
          No API keys yet. Create one to let another system read from HRMS.
        </p>
      ) : (
        <>
          <p className="text-sm text-ink-500">
            {`${String(live)} active key${live === 1 ? '' : 's'}.`}
          </p>
          <ul className="flex flex-col divide-y divide-line-200">
            {items.map((key) => (
              <ApiKeyRow key={key.id} apiKey={key} onRevoke={() => setRevoking(key)} />
            ))}
          </ul>
        </>
      )}

      {creating ? <CreateKeyDialog onClose={() => setCreating(false)} /> : null}
      {revoking ? <RevokeKeyDialog apiKey={revoking} onClose={() => setRevoking(null)} /> : null}
    </SettingsPanel>
  );
}

function ApiKeyRow({
  apiKey,
  onRevoke,
}: {
  apiKey: ApiKey;
  onRevoke: () => void;
}): React.JSX.Element {
  const state = stateOf(apiKey);

  return (
    <li className="flex flex-col gap-3 py-4 sm:flex-row sm:items-start sm:justify-between">
      <div className="min-w-0 flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-bold text-ink-800">{apiKey.name}</span>
          <Badge tone={STATE_TONE[state]}>{STATE_LABEL[state]}</Badge>
        </div>
        <code className="w-fit rounded-md bg-surface-subtle px-2 py-0.5 font-mono text-xs text-ink-600 ring-1 ring-line-300">
          {apiKey.prefix}…
        </code>
        <div className="flex flex-wrap gap-1.5">
          {apiKey.permissions.map((permission) => (
            <Tag key={permission} tone="brand">
              {labelFor(permission)}
            </Tag>
          ))}
        </div>
        <p className="text-xs text-ink-400">
          {`Created ${formatMediumDate(apiKey.createdAt)}`}
          {apiKey.createdBy ? ` by ${apiKey.createdBy.fullName}` : ''}
          {' · '}
          {apiKey.lastUsedAt
            ? `Last used ${formatInstantDateTime(apiKey.lastUsedAt)}`
            : 'Never used'}
          {apiKey.expiresAt
            ? ` · ${state === 'expired' ? 'Expired' : 'Expires'} ${formatMediumDate(apiKey.expiresAt)}`
            : ''}
          {apiKey.revokedAt ? ` · Revoked ${formatMediumDate(apiKey.revokedAt)}` : ''}
        </p>
      </div>
      {state === 'active' ? (
        <Button variant="secondary" size="sm" className="shrink-0" onClick={onRevoke}>
          Revoke
        </Button>
      ) : null}
    </li>
  );
}

/**
 * Creating a key, then the one look at it.
 *
 * One dialog with two states rather than two dialogs, so the secret is shown in the same
 * place the person was already looking and closing it is an explicit act. There is no way
 * back to the secret once this is dismissed, and the copy says so before the button does.
 */
function CreateKeyDialog({ onClose }: { onClose: () => void }): React.JSX.Element {
  const user = useCurrentUser();
  const create = useCreateApiKey();
  const toast = useToast();
  const [name, setName] = useState('');
  const [selected, setSelected] = useState<Permission[]>([]);
  const [expiresOn, setExpiresOn] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<CreatedApiKey | null>(null);

  const valid = name.trim().length > 0 && selected.length > 0;

  function toggle(permission: Permission, on: boolean): void {
    setSelected((current) =>
      on ? [...current, permission] : current.filter((item) => item !== permission),
    );
  }

  function submit(event: React.FormEvent): void {
    event.preventDefault();
    setError(null);

    if (!valid) {
      setError('A name and at least one capability are required.');

      return;
    }

    create.mutate(
      {
        name: name.trim(),
        permissions: selected,
        // The last instant of the chosen day, in the browser's zone: "expires on the 30th"
        // means it still works on the 30th.
        expiresAt: expiresOn ? new Date(`${expiresOn}T23:59:59`).toISOString() : null,
      },
      {
        onError: (cause) => {
          const message = cause instanceof ApiError ? cause.message : 'Could not create the key.';
          setError(message);
          toast.error('Key not created', { description: message });
        },
        onSuccess: (result) => {
          setCreated(result);
        },
      },
    );
  }

  if (created) {
    return <RevealKeyDialog apiKey={created} onClose={onClose} />;
  }

  return (
    <Modal
      open
      onClose={onClose}
      size="md"
      title="Create an API key"
      description="Name the system that will hold it and choose what it may read. The key is shown once, on the next screen."
      footer={
        <span className="flex flex-wrap justify-end gap-3">
          <Button variant="secondary" onClick={onClose} disabled={create.isPending}>
            Cancel
          </Button>
          <Button type="submit" form="api-key-form" disabled={create.isPending || !valid}>
            {create.isPending ? 'Creating…' : 'Create key'}
          </Button>
        </span>
      }
    >
      <form id="api-key-form" className="flex flex-col gap-5" onSubmit={submit}>
        <Field
          label="Name"
          required
          hint="Who or what holds this key, so it can be recognised later."
        >
          {(props) => (
            <Input
              {...props}
              autoFocus
              maxLength={100}
              placeholder="Performance System"
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          )}
        </Field>

        <fieldset className="flex flex-col gap-3">
          <legend className="text-sm font-semibold tracking-wide text-ink-700">
            What it may read <span className="text-danger-500">*</span>
          </legend>
          <ul className="flex flex-col divide-y divide-line-200 rounded-xl border border-line-200">
            {API_KEY_PERMISSIONS.map((permission) => {
              const held = can(user, permission);
              const meta = CAPABILITY_LABELS[permission];

              return (
                <li key={permission} className="flex items-start justify-between gap-4 px-4 py-3">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-ink-800">{labelFor(permission)}</p>
                    <p className="mt-0.5 text-xs text-ink-400">
                      {meta?.description ?? permission}
                      {held ? '' : ' You do not hold this yourself, so you cannot grant it.'}
                    </p>
                  </div>
                  <Switch
                    label={labelFor(permission)}
                    checked={selected.includes(permission)}
                    disabled={!held}
                    onChange={(on) => toggle(permission, on)}
                  />
                </li>
              );
            })}
          </ul>
        </fieldset>

        <Field label="Expires on" hint="Optional. Leave blank for a key that does not expire.">
          {(props) => (
            <Input
              {...props}
              type="date"
              min={new Date().toISOString().slice(0, 10)}
              value={expiresOn}
              onChange={(event) => setExpiresOn(event.target.value)}
              className="w-full sm:w-[220px]"
            />
          )}
        </Field>

        <SaveError message={error} />
      </form>
    </Modal>
  );
}

function RevealKeyDialog({
  apiKey,
  onClose,
}: {
  apiKey: CreatedApiKey;
  onClose: () => void;
}): React.JSX.Element {
  const toast = useToast();
  const [copied, setCopied] = useState(false);

  async function copy(): Promise<void> {
    try {
      await navigator.clipboard.writeText(apiKey.secret);
      setCopied(true);
      toast.success('Key copied');
    } catch {
      toast.error('Could not copy', { description: 'Select the key and copy it by hand.' });
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      size="md"
      title={`${apiKey.name} — your key`}
      description="Copy it now. It is not stored and cannot be shown again; if it is lost, revoke this key and create another."
      footer={
        <span className="flex flex-wrap justify-end gap-3">
          <Button onClick={onClose}>Done</Button>
        </span>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-2 rounded-xl border border-warning-600/30 bg-warning-100/40 p-4">
          <p className="text-xs font-semibold tracking-wide text-warning-900 uppercase">API key</p>
          <code
            aria-label="API key secret"
            className="block break-all rounded-md bg-white px-3 py-2 font-mono text-sm text-ink-900 ring-1 ring-line-300 select-all"
          >
            {apiKey.secret}
          </code>
          <Button variant="secondary" size="sm" className="w-fit" onClick={() => void copy()}>
            {copied ? 'Copied' : 'Copy key'}
          </Button>
        </div>

        <div className="text-sm text-ink-600">
          <p className="font-semibold text-ink-800">How the other system uses it</p>
          <p className="mt-1">
            Send it on every request as a bearer token:
            <code className="ml-1 rounded bg-surface-subtle px-1.5 py-0.5 font-mono text-xs">
              Authorization: Bearer {apiKey.prefix}…
            </code>
          </p>
          <p className="mt-2">
            It can read: {apiKey.permissions.map(labelFor).join(', ')}. Nothing else, and it cannot
            write.
          </p>
        </div>
      </div>
    </Modal>
  );
}

function RevokeKeyDialog({
  apiKey,
  onClose,
}: {
  apiKey: ApiKey;
  onClose: () => void;
}): React.JSX.Element {
  const revoke = useRevokeApiKey();
  const toast = useToast();
  const [error, setError] = useState<string | null>(null);

  function confirm(): void {
    setError(null);
    revoke.mutate(apiKey.id, {
      onError: (cause) => {
        const message = cause instanceof ApiError ? cause.message : 'Could not revoke the key.';
        setError(message);
      },
      onSuccess: () => {
        onClose();
        toast.success(`${apiKey.name} revoked`, {
          description: 'The next request made with it will be refused.',
        });
      },
    });
  }

  return (
    <Modal
      open
      onClose={onClose}
      size="sm"
      title={`Revoke ${apiKey.name}?`}
      description="The system holding this key stops working immediately. This cannot be undone; create a new key to restore access."
      footer={
        <span className="flex flex-wrap justify-end gap-3">
          <Button variant="secondary" onClick={onClose} disabled={revoke.isPending}>
            Cancel
          </Button>
          <Button variant="danger" onClick={confirm} disabled={revoke.isPending}>
            {revoke.isPending ? 'Revoking…' : 'Revoke key'}
          </Button>
        </span>
      }
    >
      <SaveError message={error} />
    </Modal>
  );
}
