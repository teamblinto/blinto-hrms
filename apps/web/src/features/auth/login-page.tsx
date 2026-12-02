import { zodResolver } from '@hookform/resolvers/zod';
import { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { useLocation, useNavigate } from 'react-router-dom';
import { z } from 'zod';

import { Button } from '@/design/button';
import { Field, Input } from '@/design/field';
import { MESSAGES } from '@/design/messages';
import { useToast } from '@/design/toast-context';
import { ApiError } from '@/lib/api-client';

import { AuthLayout } from './auth-layout';
import { GoogleSignInButton } from './google-sign-in-button';
import { useAuth } from './session-context';

const schema = z.object({
  email: z.string().trim().min(1, MESSAGES.required).pipe(z.email(MESSAGES.email)),
  password: z.string().min(1, MESSAGES.required),
});
type LoginForm = z.infer<typeof schema>;

/** Where to go after signing in: the page that sent the user here, else the dashboard. */
function useReturnTo(): string {
  const state = useLocation().state as { from?: string } | null;

  return state?.from ?? '/dashboard';
}

/** `#/login` (screens.js:107-109) with D15 and D16. */
export default function LoginPage(): React.JSX.Element {
  const { signIn, signInWithGoogle } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const to = useReturnTo();
  const {
    register,
    handleSubmit,
    setError,
    clearErrors,
    formState: { errors, isSubmitting },
  } = useForm<LoginForm>({
    resolver: zodResolver(schema),
    reValidateMode: 'onSubmit',
    defaultValues: { email: '', password: '' },
  });

  useEffect(() => {
    document.title = 'Log in | Blinto HRMS';
  }, []);

  const done = () => {
    void navigate(to, { replace: true });
  };

  // Typing clears the field's message, as the prototype does (app.js:121).
  const clearOnInput = (name: keyof LoginForm) => ({
    onChange: () => {
      clearErrors(name);
    },
  });

  return (
    <AuthLayout>
      <form
        noValidate
        onSubmit={(e) => {
          void handleSubmit(async ({ email, password }) => {
            try {
              await signIn(email, password);
              done();
            } catch (cause) {
              setError(
                'password',
                { message: cause instanceof ApiError ? cause.message : String(cause) },
                { shouldFocus: true },
              );
            }
          })(e);
        }}
      >
        <h1>Welcome to Blinto</h1>
        <GoogleSignInButton
          onCredential={(credential) => {
            signInWithGoogle(credential).then(done, (cause: unknown) => {
              toast(cause instanceof ApiError ? cause.message : String(cause));
            });
          }}
        />
        <Field label="Email" error={errors.email?.message}>
          <Input
            type="email"
            placeholder="name@company.com"
            autoComplete="username"
            required
            {...register('email', clearOnInput('email'))}
          />
        </Field>
        <Field label="Password" error={errors.password?.message}>
          <Input
            type="password"
            autoComplete="current-password"
            required
            {...register('password', clearOnInput('password'))}
          />
        </Field>
        <Button cls="pri lg" type="submit" disabled={isSubmitting}>
          Log in
        </Button>
        <button
          type="button"
          className="link"
          style={{ alignSelf: 'flex-start' }}
          onClick={() => {
            toast('Ask HR or Admin to reset your password.');
          }}
        >
          Forgot password?
        </button>
      </form>
    </AuthLayout>
  );
}
