import { type FormEvent, useState } from 'react';
import { useNavigate } from 'react-router-dom';

import closeIcon from '@/assets/icons/close.svg';
import infoMuted from '@/assets/icons/info-muted.svg';
import lockIcon from '@/assets/icons/lock.svg';
import { Avatar } from '@/components/ui/avatar';
import { Button, IconButton } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EnumBadge } from '@/components/ui/enum-badge';
import { Field } from '@/components/ui/field';
import { Icon } from '@/components/ui/icon';
import { CONTROL_BASE, Input } from '@/components/ui/input';
import { PasswordInput } from '@/components/ui/password-input';
import { PageHeader } from '@/components/ui/page-header';
import { useToast } from '@/components/ui/toast-context';
import { authApi, employeesApi } from '@/data/api';
import { useCurrentUser, useSession } from '@/features/auth/session-context';
import { OnboardingSection, TeamGroupSection } from '@/features/onboarding/onboarding-section';
import { ApiError } from '@/lib/api-client';
import { cn } from '@/lib/cn';

import { TelegramSection } from './telegram-section';

export function ProfilePage(): React.JSX.Element {
  const user = useCurrentUser();
  const navigate = useNavigate();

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

        <DetailsSection />
        <EmploymentSection />
        <OnboardingSection />
        <TelegramSection />
        <TeamGroupSection />
        <PasswordSection />
      </Card>
    </>
  );
}

/**
 * The part of a profile that belongs to the person rather than to the job.
 *
 * Only what the API actually accepts on `PATCH /users/me`: name and phone. Email, department,
 * job title and access level were previously offered here as editable controls and none of
 * them could ever have been saved -- the server refuses all four on this endpoint, and role
 * and status have their own administrator-only routes. A form that presents a field the
 * server will not take is worse than one that omits it: it invites somebody to type a new
 * email address, press Save, and believe it took.
 */
function DetailsSection(): React.JSX.Element {
  const user = useCurrentUser();
  const { reload } = useSession();
  const toast = useToast();
  const [firstName, setFirstName] = useState(user.firstName);
  const [lastName, setLastName] = useState(user.lastName);
  const [phone, setPhone] = useState(user.phone);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const changed =
    firstName.trim() !== user.firstName ||
    lastName.trim() !== user.lastName ||
    phone.trim() !== user.phone;

  const valid = firstName.trim().length > 0 && lastName.trim().length > 0;

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setError(null);
    setStatus(null);
    setSaving(true);

    try {
      await employeesApi.updateMe({
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        // Sent as an empty string to clear it, which is the only way to remove a number.
        phone: phone.trim(),
      });

      // The name and avatar appear in the header, the sidebar and every workforce list, so
      // the cached session is refetched rather than patched in place.
      await reload();
      setStatus('Profile updated.');
      toast.success('Profile updated');
    } catch (cause) {
      const message = cause instanceof ApiError ? cause.message : 'Could not save your profile.';
      setError(message);
      toast.error('Profile not saved', { description: message });
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={(event) => void handleSubmit(event)} className="flex flex-col gap-6 px-6 py-8">
      <div>
        <h2 className="text-base font-semibold text-ink-800">Your Details</h2>
        <p className="mt-1 text-sm text-ink-500">
          The parts of your profile you can change yourself.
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

      <div className="grid gap-5 sm:gap-6 md:grid-cols-2 md:gap-8">
        <Field label="First name" required>
          {(props) => (
            <Input
              {...props}
              value={firstName}
              maxLength={100}
              autoComplete="given-name"
              onChange={(event) => setFirstName(event.target.value)}
            />
          )}
        </Field>
        <Field label="Last name" required>
          {(props) => (
            <Input
              {...props}
              value={lastName}
              maxLength={100}
              autoComplete="family-name"
              onChange={(event) => setLastName(event.target.value)}
            />
          )}
        </Field>
      </div>

      <Field label="Phone number" hint="Used by HR to reach you. Leave it empty to remove it.">
        {(props) => (
          <Input
            {...props}
            type="tel"
            value={phone}
            maxLength={30}
            autoComplete="tel"
            onChange={(event) => setPhone(event.target.value)}
          />
        )}
      </Field>

      <div className="flex flex-wrap items-center justify-end gap-4">
        <Button
          variant="secondary"
          type="button"
          disabled={!changed || saving}
          onClick={() => {
            setFirstName(user.firstName);
            setLastName(user.lastName);
            setPhone(user.phone);
            setError(null);
            setStatus(null);
          }}
        >
          Discard
        </Button>
        <Button type="submit" disabled={!changed || !valid || saving}>
          {saving ? 'Saving…' : 'Save changes'}
        </Button>
      </div>
    </form>
  );
}

/**
 * Employment facts, stated rather than offered as fields.
 *
 * Shown read-only instead of hidden, because these are things people come to this page to
 * check -- "what department am I in", "what is my employee number". Removing them would
 * answer the wrong question. What is removed is the *ability to edit* them, which never
 * existed on the server in the first place.
 */
function EmploymentSection(): React.JSX.Element {
  const user = useCurrentUser();

  /*
   * Who decides this person's leave, stated plainly.
   *
   * The one place somebody will look for the answer. "HR" is a real answer rather than a gap:
   * it is what happens for anybody with no manager named -- so the field says so instead of
   * showing a dash and leaving them to guess. Somebody who is their own manager is told as
   * much, since seeing their own name there would read as a mistake.
   */
  const approver = !user.managerUserId
    ? 'HR'
    : user.managerUserId === user.id
      ? 'You (your own manager)'
      : (user.managerName ?? 'Your manager');

  const rows: readonly { label: string; value: React.ReactNode }[] = [
    { label: 'Employee ID', value: user.employeeId },
    { label: 'Email', value: user.email },
    { label: 'Department', value: user.department || '—' },
    { label: 'Job title', value: user.title || '—' },
    { label: 'Leave approved by', value: approver },
    { label: 'Access level', value: <EnumBadge value={user.role} /> },
  ];

  return (
    <section className="flex flex-col gap-4 border-t border-line-300 px-6 py-8">
      <div>
        <h2 className="text-base font-semibold text-ink-800">Employment</h2>
        <p className="mt-1 text-sm text-ink-500">
          Set by HR and administrators. Ask them if any of it needs changing — including your email
          address, which is also how you sign in.
        </p>
      </div>

      <dl className="grid gap-x-8 gap-y-4 sm:grid-cols-2">
        {rows.map((row) => (
          <div key={row.label} className="flex flex-col gap-0.5">
            <dt className="text-xs font-semibold tracking-wide text-ink-400 uppercase">
              {row.label}
            </dt>
            <dd className="text-sm font-medium wrap-break-word text-ink-800">{row.value}</dd>
          </div>
        ))}
      </dl>
    </section>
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
  const toast = useToast();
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
      toast.success('Password updated', {
        description: 'Every other device has been signed out.',
      });
    } catch (cause) {
      const message = cause instanceof ApiError ? cause.message : 'Could not update the password.';
      setError(message);
      toast.error('Password not updated', { description: message });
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

/**
 * A labelled password field with the padlock this form has always shown.
 *
 * The eye itself now lives in `PasswordInput`, shared with the login screen and the forced
 * change: this had the only working toggle in the app, built with a single icon that looked
 * identical whether the password was showing or not.
 */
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
  return (
    <Field label={label} required hint={hint}>
      {(props) => (
        <>
          <Icon
            src={lockIcon}
            size={16}
            className="pointer-events-none absolute top-1/2 left-4 z-10 -translate-y-1/2"
          />
          <PasswordInput
            {...props}
            name={name}
            autoComplete={autoComplete}
            // Room for the padlock on the left; the eye reserves its own on the right.
            className={cn(CONTROL_BASE, 'pl-11')}
            containerClassName="relative"
          />
        </>
      )}
    </Field>
  );
}
