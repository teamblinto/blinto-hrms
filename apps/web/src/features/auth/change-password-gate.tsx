import { PASSWORD_RULE, PASSWORD_RULE_MESSAGE } from '@repo/types';
import { type FormEvent, useState } from 'react';

import { ApiError } from '@/lib/api-client';

import { useSession } from './session-context';

/**
 * Stands in front of the app while `mustChangePassword` is set. Unstyled until WP1 rebuilds
 * it with the design system.
 */
export function ChangePasswordGate(): React.JSX.Element {
  const { changePassword } = useSession();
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

    if (!PASSWORD_RULE.test(next)) {
      setError(PASSWORD_RULE_MESSAGE);
      return;
    }

    setError(null);
    setSubmitting(true);

    try {
      await changePassword(read('currentPassword'), next);
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.message : 'Could not change the password.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main>
      <h1>Choose a new password</h1>
      <form onSubmit={(event) => void onSubmit(event)}>
        <label>
          Current password
          <input name="currentPassword" type="password" required autoComplete="current-password" />
        </label>
        <label>
          New password
          <input name="newPassword" type="password" required autoComplete="new-password" />
        </label>
        <p>At least 12 characters, 1 uppercase letter and 1 number.</p>
        {error ? <p role="alert">{error}</p> : null}
        <button type="submit" disabled={submitting}>
          Change password
        </button>
      </form>
    </main>
  );
}
