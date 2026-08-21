import { type FormEvent, useState } from 'react';
import { useNavigate } from 'react-router-dom';

import closeIcon from '@/assets/icons/close.svg';
import eyeIcon from '@/assets/icons/eye.svg';
import infoMuted from '@/assets/icons/info-muted.svg';
import lockIcon from '@/assets/icons/lock.svg';
import { ROUTES } from '@/app/navigation';
import { Avatar } from '@/components/ui/avatar';
import { Button, IconButton } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EnumBadge } from '@/components/ui/enum-badge';
import { Field } from '@/components/ui/field';
import { Icon } from '@/components/ui/icon';
import { Input, Select } from '@/components/ui/input';
import { PageHeader } from '@/components/ui/page-header';
import { authApi } from '@/data/api';
import { DEPARTMENT_OPTIONS, ROLE_OPTIONS } from '@/data/fixtures';
import { useCurrentUser, useSession } from '@/features/auth/session-context';
import { ApiError } from '@/lib/api-client';

const DEPARTMENTS = DEPARTMENT_OPTIONS.filter((option) => option.value !== 'all');

export function ProfilePage(): React.JSX.Element {
  const user = useCurrentUser();
  const navigate = useNavigate();
  const [photoRemoved, setPhotoRemoved] = useState(false);
  const [role, setRole] = useState('');
  const [department, setDepartment] = useState('');

  function handleSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    void navigate(ROUTES.dashboard);
  }

  return (
    <>
      <PageHeader
        title="Your Profile"
        description="Your details, and how you sign in."
        actions={
          <IconButton label="Close profile" onClick={() => void navigate(-1)}>
            <Icon src={closeIcon} size={14} />
          </IconButton>
        }
      />

      <Card className="overflow-hidden">
        <div className="border-b border-line-200 bg-surface-muted px-6 py-4">
          <div className="flex flex-wrap items-center gap-4">
            <Avatar name={user.name} src={user.avatarUrl} size={56} />
            <div className="min-w-0">
              <p className="font-display text-lg font-bold tracking-tight text-ink-900">
                {user.name}
              </p>
              <p className="text-sm text-ink-500">{user.email}</p>
            </div>
            <div className="ml-auto flex flex-wrap items-center gap-2">
              <EnumBadge value={user.role} />
              {/*
                Which sign-in methods this account actually has. Worth stating plainly: it is
                the difference between "set a password" and "change" below, and somebody who
                only ever used Google has no idea whether a password exists.
              */}
              {user.hasGoogle ? <EnumBadge value="Google" emphasis="quiet" /> : null}
              {user.hasPassword ? <EnumBadge value="Password" emphasis="quiet" /> : null}
            </div>
          </div>
        </div>

      <form onSubmit={handleSubmit} className="flex flex-col gap-8 px-6 py-8">
        <section className="flex flex-col gap-3">
          <h2 className="text-base font-semibold text-ink-800">Profile Photo</h2>
          <div className="flex items-center gap-4">
            <div className="relative">
              <Avatar name={user.name} src={photoRemoved ? undefined : user.avatarUrl} size={44} />
              {photoRemoved ? null : (
                <button
                  type="button"
                  aria-label="Remove profile photo"
                  onClick={() => setPhotoRemoved(true)}
                  className="absolute -top-1 -right-1 flex size-4 items-center justify-center rounded-full bg-danger-500 text-[9px] leading-none text-white"
                >
                  <span aria-hidden="true">✕</span>
                </button>
              )}
            </div>
            <Button variant="secondary" size="sm" className="rounded-lg">
              Change
            </Button>
          </div>
          <p className="text-xs text-ink-400">Min 400x400px, PNG or JPEG formats.</p>
        </section>

        <Field label="Full name">
          {(props) => <Input {...props} defaultValue={user.name} autoComplete="name" />}
        </Field>

        <Field label="Email">
          {(props) => (
            <Input {...props} type="email" defaultValue={user.email} autoComplete="email" />
          )}
        </Field>

        <Field label="Phone Number">
          {(props) => <Input {...props} type="tel" defaultValue={user.phone} autoComplete="tel" />}
        </Field>

        <div className="grid gap-5 sm:gap-6 md:grid-cols-2 md:gap-8">
          <Field label="Role">
            {(props) => (
              <Select
                {...props}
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
                options={DEPARTMENTS}
                placeholder="Select depeartment"
                value={department}
                onChange={(event) => setDepartment(event.target.value)}
              />
            )}
          </Field>
        </div>

        {/*
          These fields do not persist yet -- there is no call behind Save Changes -- so the
          form says so rather than implying an edit was kept. The password section below is
          wired and does work.
        */}
        <p className="rounded-xl bg-warning-50 px-4 py-3 text-sm leading-relaxed text-warning-900 ring-1 ring-warning-600/20">
          Editing these details is not connected yet. Saving will not keep the changes.
        </p>

        <div className="flex flex-wrap justify-end gap-4">
          <Button variant="secondary" onClick={() => void navigate(-1)}>
            Cancel
          </Button>
          <Button type="submit" disabled>
            Save Changes
          </Button>
        </div>
      </form>

        <PasswordSection />
      </Card>
    </>
  );
}

/**
 * Setting a first password, or changing an existing one.
 *
 * Which of the two is offered comes from the account rather than from a toggle: somebody
 * who signed up with Google has no current password to prove, and asking for one would be
 * an unanswerable question. It is its own form, submitted separately from the profile
 * fields above, so a rejected password cannot discard edits to the rest.
 */
function PasswordSection(): React.JSX.Element {
  const user = useCurrentUser();
  const { changePassword } = useSession();
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const settingFirst = !user.hasPassword;

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const read = (name: string): string => {
      const value = data.get(name);

      return typeof value === 'string' ? value : '';
    };

    setError(null);
    setStatus(null);

    if (read('newPassword') !== read('confirmPassword')) {
      setError('The two new passwords do not match.');

      return;
    }

    setSaving(true);

    try {
      if (settingFirst) {
        await authApi.setPassword(read('newPassword'));
        // Nothing about the session changes, but `hasPassword` has, and it is read in a
        // few places. Reloading is the simplest way to have them all agree, and this
        // happens once in the life of an account.
        globalThis.location.reload();

        return;
      }

      await changePassword(read('currentPassword'), read('newPassword'));
      form.reset();
      setStatus('Password updated. Every other session has been signed out.');
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.message : 'Could not update the password.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <form
      onSubmit={(event) => void handleSubmit(event)}
      className="flex flex-col gap-6 border-t border-line-300 px-6 py-8"
    >
      <div>
        <h2 className="text-base font-semibold text-ink-800">
          {settingFirst ? 'Set a Password' : 'Change Password'}
        </h2>
        <p className="mt-1 text-sm text-ink-500">
          {settingFirst
            ? 'Optional. You can keep signing in with Google — a password simply adds a second way in.'
            : 'Update password for enhanced account security.'}
        </p>
      </div>

      {error ? (
        <p role="alert" className="rounded-lg bg-danger-50 px-4 py-3 text-sm text-danger-700">
          {error}
        </p>
      ) : null}

      {status ? (
        <p role="status" className="rounded-lg bg-success-50 px-4 py-3 text-sm text-success-500">
          {status}
        </p>
      ) : null}

      {settingFirst ? null : (
        <PasswordField
          name="currentPassword"
          label="Current Password"
          autoComplete="current-password"
        />
      )}
      <PasswordField name="newPassword" label="New Password" autoComplete="new-password" />
      <PasswordField
        name="confirmPassword"
        label="Confirm New Password"
        autoComplete="new-password"
        hint={
          <span className="flex items-center gap-1.5">
            <Icon src={infoMuted} size={12} />
            At least 12 characters.
          </span>
        }
      />

      <div className="flex justify-end">
        <Button type="submit" disabled={saving}>
          {saving ? 'Saving…' : settingFirst ? 'Set password' : 'Update password'}
        </Button>
      </div>
    </form>
  );
}

function PasswordField({
  autoComplete,
  hint,
  label,
  name,
}: {
  autoComplete: string;
  hint?: React.ReactNode;
  label: string;
  name: string;
}): React.JSX.Element {
  const [visible, setVisible] = useState(false);

  return (
    <Field label={label} required hint={hint}>
      {(props) => (
        <div className="relative">
          <Icon src={lockIcon} size={16} className="absolute top-1/2 left-4 -translate-y-1/2" />
          <Input
            {...props}
            name={name}
            type={visible ? 'text' : 'password'}
            autoComplete={autoComplete}
            className="px-11"
          />
          <IconButton
            label={visible ? `Hide ${label}` : `Show ${label}`}
            onClick={() => setVisible((current) => !current)}
            className="absolute top-1/2 right-2 -translate-y-1/2 p-1.5"
          >
            <Icon src={eyeIcon} size={16} />
          </IconButton>
        </div>
      )}
    </Field>
  );
}
