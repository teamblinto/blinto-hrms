import { type FormEvent, useState } from 'react';

import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { ApiError } from '@/lib/api-client';

import { useSession } from './session-context';

const MIN_LENGTH = 12;

/**
 * Stands in front of the application until an administrator-issued password is replaced.
 *
 * The design has no screen for this, but the API sets `mustChangePassword` on every
 * account it provisions and the credential was handed over out of band -- possibly over a
 * chat message -- so letting it stay in use indefinitely would defeat the point of
 * issuing a temporary one. Changing it also revokes every other session.
 */
export function ChangePasswordGate(): React.JSX.Element {
  const { changePassword, user } = useSession();
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const read = (name: string): string => {
      const value = form.get(name);

      return typeof value === 'string' ? value : '';
    };

    const next = read('newPassword');

    if (next !== read('confirmPassword')) {
      setError('The two new passwords do not match.');

      return;
    }

    setError(null);
    setSubmitting(true);

    try {
      await changePassword(read('currentPassword'), next);
    } catch (cause) {
      setError(
        cause instanceof ApiError
          ? (cause.fieldError('newPassword') ?? cause.message)
          : 'Could not change the password.',
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-surface-subtle px-6 py-12">
      <Card className="w-full max-w-lg p-8">
        <h1 className="font-display text-2xl font-bold tracking-tight text-ink-900 sm:text-3xl">
          Choose a new password
        </h1>
        <p className="mt-2 text-base text-ink-500">
          {`Welcome, ${user?.name ?? 'there'}. The password you were given is temporary — set your own to continue.`}
        </p>

        <form onSubmit={(event) => void onSubmit(event)} className="mt-8 flex flex-col gap-6">
          <Field label="Current password">
            {(props) => (
              <Input
                {...props}
                name="currentPassword"
                type="password"
                required
                autoComplete="current-password"
              />
            )}
          </Field>

          <Field label="New password" hint={`At least ${String(MIN_LENGTH)} characters.`}>
            {(props) => (
              <Input
                {...props}
                name="newPassword"
                type="password"
                required
                minLength={MIN_LENGTH}
                autoComplete="new-password"
              />
            )}
          </Field>

          <Field label="Confirm new password">
            {(props) => (
              <Input
                {...props}
                name="confirmPassword"
                type="password"
                required
                minLength={MIN_LENGTH}
                autoComplete="new-password"
              />
            )}
          </Field>

          {error ? (
            <p role="alert" className="rounded-lg bg-danger-50 px-4 py-3 text-base text-danger-700">
              {error}
            </p>
          ) : null}

          <Button type="submit" disabled={submitting}>
            {submitting ? 'Saving…' : 'Set password and continue'}
          </Button>
        </form>
      </Card>
    </main>
  );
}
