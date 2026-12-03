import { zodResolver } from '@hookform/resolvers/zod';
import { PASSWORD_RULE, PASSWORD_RULE_MESSAGE } from '@repo/types';
import { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';

import { Button } from '@/design/button';
import { Field, Input } from '@/design/field';
import { MESSAGES } from '@/design/messages';
import { useToast } from '@/design/toast-context';
import { ApiError } from '@/lib/api-client';

import { AuthLayout } from './auth-layout';
import { useAuth } from './session-context';

const schema = z
  .object({
    cur: z.string().min(1, MESSAGES.required),
    n1: z.string().min(1, MESSAGES.required).regex(PASSWORD_RULE, PASSWORD_RULE_MESSAGE),
    n2: z.string().min(1, MESSAGES.required),
  })
  .refine((v) => v.n1 === v.n2, { path: ['n2'], message: 'Passwords do not match.' });
type PasswordForm = z.infer<typeof schema>;

/**
 * Stands in front of the app while `mustChangePassword` is set. The prototype has no forced
 * change screen, so this is its "Change password" form (screens.js:99, D6) in the sign-in frame.
 */
export function ChangePasswordGate(): React.JSX.Element {
  const { changePassword } = useAuth();
  const toast = useToast();
  const {
    register,
    handleSubmit,
    setError,
    clearErrors,
    formState: { errors, isSubmitting },
  } = useForm<PasswordForm>({
    resolver: zodResolver(schema),
    reValidateMode: 'onSubmit',
    defaultValues: { cur: '', n1: '', n2: '' },
  });

  useEffect(() => {
    document.title = 'Change password | Blinto HRMS';
  }, []);

  const field = (name: keyof PasswordForm) =>
    register(name, {
      onChange: () => {
        clearErrors(name);
      },
    });

  return (
    <AuthLayout>
      <form
        noValidate
        onSubmit={(e) => {
          void handleSubmit(async ({ cur, n1 }) => {
            try {
              await changePassword(cur, n1);
              toast('Password updated');
            } catch (cause) {
              if (cause instanceof ApiError && cause.fieldError('currentPassword')) {
                setError(
                  'cur',
                  { message: cause.fieldError('currentPassword') },
                  { shouldFocus: true },
                );
              } else {
                setError(
                  'n1',
                  {
                    message:
                      cause instanceof ApiError
                        ? (cause.fieldError('newPassword') ?? cause.message)
                        : String(cause),
                  },
                  { shouldFocus: true },
                );
              }
            }
          })(e);
        }}
      >
        <h1>Change password</h1>
        <Field label="Current password" error={errors.cur?.message}>
          <Input type="password" autoComplete="current-password" required {...field('cur')} />
        </Field>
        <Field
          label="New password"
          error={errors.n1?.message}
          help="At least 12 characters, 1 uppercase letter and 1 number."
        >
          <Input type="password" autoComplete="new-password" required {...field('n1')} />
        </Field>
        <Field label="Confirm new password" error={errors.n2?.message}>
          <Input type="password" autoComplete="new-password" required {...field('n2')} />
        </Field>
        <Button cls="pri lg" type="submit" disabled={isSubmitting}>
          Update password
        </Button>
      </form>
    </AuthLayout>
  );
}
