import { zodResolver } from '@hookform/resolvers/zod';
import { type ReactNode, useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { z } from 'zod';

import { Button } from '@/design/button';
import { Field, Input } from '@/design/field';
import { MESSAGES } from '@/design/messages';
import { useToast } from '@/design/toast-context';
import { ApiError } from '@/lib/api-client';

import { AuthLayout } from './auth-layout';
import { googleOn } from './google-only';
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

/** `#/login` (screens.js:112-116): Google only (see `googleOn` for the password form). */
export default function LoginPage(): React.JSX.Element {
  const { signInWithGoogle } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const [query] = useSearchParams();
  const to = useReturnTo();
  const google = googleOn();
  const password = !google || query.has('password');

  useEffect(() => {
    document.title = 'Log in | Blinto HRMS';
  }, []);

  const done = () => {
    void navigate(to, { replace: true });
  };
  const intro = (
    <>
      <h1>Welcome to Blinto</h1>
      {google ? (
        <>
          {password ? null : <p className="small">Log in with your work Google account.</p>}
          <GoogleSignInButton
            onCredential={(credential) => {
              signInWithGoogle(credential).then(done, (cause: unknown) => {
                toast(cause instanceof ApiError ? cause.message : String(cause));
              });
            }}
          />
        </>
      ) : null}
    </>
  );

  return (
    <AuthLayout>
      {password ? (
        <PasswordForm onDone={done}>
          {intro}
          {google ? (
            <div className="ordiv">
              <span>or log in with email</span>
            </div>
          ) : null}
        </PasswordForm>
      ) : (
        <div className="gonly">{intro}</div>
      )}
    </AuthLayout>
  );
}

function PasswordForm({
  onDone,
  children,
}: {
  onDone: () => void;
  children: ReactNode;
}): React.JSX.Element {
  const { signIn } = useAuth();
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

  // Typing clears the field's message, as the prototype does (app.js:121).
  const clearOnInput = (name: keyof LoginForm) => ({
    onChange: () => {
      clearErrors(name);
    },
  });

  return (
    <form
      noValidate
      onSubmit={(e) => {
        void handleSubmit(async ({ email, password }) => {
          try {
            await signIn(email, password);
            onDone();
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
      {children}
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
    </form>
  );
}
