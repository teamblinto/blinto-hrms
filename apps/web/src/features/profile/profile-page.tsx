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
import { Field } from '@/components/ui/field';
import { Icon } from '@/components/ui/icon';
import { Input, Select } from '@/components/ui/input';
import { DEPARTMENT_OPTIONS, ROLE_OPTIONS } from '@/data/fixtures';
import { useCurrentUser } from '@/features/auth/session-context';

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
    <Card className="overflow-hidden">
      <header className="flex items-center justify-between gap-4 border-b border-line-300 px-6 py-5">
        <h1 className="font-display text-2xl font-bold text-ink-800">Profile Information</h1>
        <IconButton label="Close profile" onClick={() => void navigate(-1)}>
          <Icon src={closeIcon} size={14} />
        </IconButton>
      </header>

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

        <div className="grid gap-8 md:grid-cols-2">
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

        <section className="flex flex-col gap-6 border-t border-line-300 pt-8">
          <div>
            <h2 className="text-base font-semibold text-ink-800">Change Password</h2>
            <p className="mt-1 text-sm text-ink-500">
              Update password for enhanced account security.
            </p>
          </div>

          <PasswordField label="Current Password" autoComplete="current-password" />
          <PasswordField label="New Password" autoComplete="new-password" />
          <PasswordField
            label="Confirm New Password"
            autoComplete="new-password"
            hint={
              <span className="flex items-center gap-1.5">
                <Icon src={infoMuted} size={12} />
                Must contain 1 uppercase letter, 1 number, min. 8 characters.
              </span>
            }
          />
        </section>

        <div className="flex flex-wrap justify-end gap-4">
          <Button variant="secondary" onClick={() => void navigate(-1)}>
            Cancel
          </Button>
          <Button type="submit">Save Changes</Button>
        </div>
      </form>
    </Card>
  );
}

function PasswordField({
  autoComplete,
  hint,
  label,
}: {
  autoComplete: string;
  hint?: React.ReactNode;
  label: string;
}): React.JSX.Element {
  const [visible, setVisible] = useState(false);

  return (
    <Field label={label} required hint={hint}>
      {(props) => (
        <div className="relative">
          <Icon src={lockIcon} size={16} className="absolute top-1/2 left-4 -translate-y-1/2" />
          <Input
            {...props}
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
