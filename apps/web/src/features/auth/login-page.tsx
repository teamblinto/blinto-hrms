import { type FormEvent, useId, useState } from 'react';
import { Navigate } from 'react-router-dom';

import logo from '@/assets/icons/logo-blinto.svg';
import logoWhite from '@/assets/icons/logo-blinto-white.svg';
import { ROUTES } from '@/app/navigation';
import { PasswordInput } from '@/components/ui/password-input';
import { ApiError } from '@/lib/api-client';

import { GoogleSignInButton } from './google-sign-in-button';
import { useSession } from './session-context';

/**
 * The sign-in fields.
 *
 * Ordinary form sizing rather than the 61px-tall, 22px-label controls the Figma frame drew
 * at hero scale: this screen sits next to a Google button whose height Google fixes, and
 * two controls of visibly different sizes is the one thing that makes a login look
 * unfinished.
 */
/**
 * What the brand panel says the system is for.
 *
 * Three, because a fourth stops being read — and phrased as capabilities rather than
 * marketing, since everybody who reaches this screen already works here.
 */
const HIGHLIGHTS = [
  { title: 'Attendance', body: 'Clock in and out, measured against your own shift.' },
  { title: 'Leave', body: 'Apply, track the balance, see the decision.' },
  { title: 'Calendar', body: 'Holidays, events, and who is away.' },
];

const FIELD_CLASS =
  'w-full rounded-lg border border-line-400 bg-white px-3.5 py-2.5 text-sm text-ink-800 ' +
  'transition-all duration-200 ease-out placeholder:text-ink-400 hover:border-brand-200 ' +
  'focus:border-brand-500 focus:shadow-[0_0_0_3px_rgb(0_102_255/0.12)] focus:outline-none';

/**
 * The field labels.
 *
 * `font-medium` at 13px with normal letter-spacing. The previous `font-semibold tracking-wide`
 * was the problem: widened tracking belongs to small-caps section labels, and applying it to
 * an ordinary form label makes it compete with the heading above it. A label is a quiet
 * annotation on its field — it should be legible and then get out of the way.
 */
const LABEL_CLASS = 'text-[13px] leading-none font-medium text-ink-600';

export function LoginPage(): React.JSX.Element {
  const { signIn, signInWithGoogle, user } = useSession();
  const emailId = useId();
  const passwordId = useId();
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  /** Set when Google succeeded but nobody has approved the account yet. */
  const [pending, setPending] = useState<boolean>(false);

  if (user) {
    return <Navigate to={ROUTES.dashboard} replace />;
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    // FormData entries are string | File; these inputs are text, so narrow explicitly
    // rather than stringifying whatever came back.
    const readField = (name: string): string => {
      const value = form.get(name);

      return typeof value === 'string' ? value : '';
    };
    setError(null);
    setSubmitting(true);

    try {
      setPending(false);
      await signIn(readField('email'), readField('password'));
      // No navigation here: the guard redirects as soon as the session resolves, so the
      // route is decided in one place rather than in every entry point.
    } catch (cause) {
      setError(
        cause instanceof ApiError ? cause.message : 'Could not reach the server. Please try again.',
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function onGoogleCredential(idToken: string): Promise<void> {
    setError(null);
    setPending(false);
    setSubmitting(true);

    try {
      // Null means the account exists and is waiting on an approver. Nothing failed, so
      // this is a message rather than an error, and it stays on screen until they retry.
      const session = await signInWithGoogle(idToken);
      setPending(session === null);
    } catch (cause) {
      setError(
        cause instanceof ApiError ? cause.message : 'Could not reach the server. Please try again.',
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    /*
     * 38/62 rather than a fixed 565px left column.
     *
     * The fixed width was the root of what looked wrong: on a wide monitor the navy panel
     * stayed narrow while the white side grew to fill everything, so the two halves were
     * visibly unrelated. Proportional columns hold the relationship at any width.
     *
     * The brand panel takes the smaller share deliberately. It is context, not the task --
     * anything approaching half the screen makes the marketing outweigh the one thing
     * somebody came here to do.
     */
    <div className="grid min-h-dvh lg:grid-cols-[38fr_62fr]">
      {/*
        Desktop only. Below `lg` the grid collapses to one column, so this panel used to stack
        *above* the form: a phone opened on a full screen of navy branding and had to scroll
        past the logo, a headline and three tiles to reach the password field. On the one screen
        whose entire job is to be signed in through, context should never come before the task.
        The logo reappears above the form instead, so mobile is not left unbranded.
      */}
      <section className="relative hidden flex-col overflow-hidden bg-linear-to-b from-brand-700 via-brand-800 to-brand-900 px-6 py-7 text-white sm:px-8 sm:py-10 lg:flex lg:px-12 lg:py-12">
        {/* Two soft lights, off-canvas, so the flat navy has a direction without a pattern. */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-40 -left-32 size-115 rounded-full bg-brand-500/25 blur-3xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-28 -bottom-40 size-95 rounded-full bg-brand-500/15 blur-3xl"
        />
        {/*
          Sized as a fraction of the panel, not in pixels.

          A fixed height cannot hold its place here, because the panel's width is a
          proportion of the viewport (the 38fr column) while `h-20` is a constant. The
          logo therefore occupied a different share of the panel at every window size:
          114% at the 1024px breakpoint -- overflowing, and only saved by `max-w-full` --
          69% on a 1536px screen, 53% on the same screen zoomed to 80%, and 38% on an
          ultrawide. It looked right at exactly one width and wrong either side of it.

          68% is the share it had at the size it was designed against, so that ratio is
          what is held constant instead. Browser zoom changes the CSS viewport width, so
          a proportion survives it for the same reason it survives a resize -- there is
          nothing left that is measured in pixels.

          `min()` adds one guard: on a short, wide window the proportional width would
          make the logo tall enough to push the tagline and the three tiles out of a
          panel that clips its overflow. Below roughly 720px of viewport height the vh
          term takes over, and above it the percentage always wins.

          The height is deliberately unset -- the `width`/`height` attributes give the
          intrinsic ratio, and the global `img { height: auto }` rule derives the rest,
          so the aspect can never be wrong.
        */}
        <img
          src={logoWhite}
          alt="Blinto"
          width={239}
          height={57}
          className="relative w-[min(68%,58vh)] min-w-36 shrink-0 mx-auto"
        />

        {/* `my-auto` on both columns is what actually balances them: each half centres its
            own content, so neither is anchored to the top while the other floats. */}
        <div className="animate-rise  my-auto mx-auto py-10 px-5">
          <h1 className="font-display text-3xl leading-[1.15] font-bold tracking-tight sm:text-4xl">
            Everything HR, in one place.
          </h1>
          <p className="mt-4 text-base leading-relaxed text-brand-100">
            Attendance, leave, and the people who work here — kept in one system instead of three
            spreadsheets.
          </p>

          <ul className="mt-10 flex flex-col gap-3">
            {HIGHLIGHTS.map((highlight) => (
              <li
                key={highlight.title}
                // A translucent tile rather than a bullet: it gives the list an edge against
                // the gradient, which plain text on a graduated ground never quite gets.
                className="rounded-xl border border-white/10 bg-white/5 px-4 py-3 backdrop-blur-sm"
              >
                <p className="text-sm font-semibold text-white">{highlight.title}</p>
                <p className="mt-0.5 text-xs leading-relaxed text-brand-100">{highlight.body}</p>
              </li>
            ))}
          </ul>
        </div>

        <p className="relative text-xs text-brand-200 px-6">
          Internal system. Access is granted by an administrator.
        </p>
      </section>

      <section className="flex items-center justify-center bg-white px-5 py-10 sm:px-6 sm:py-12 lg:px-12">
        {/*
          No card. A card inside a half-page column is a box inside a box -- the split itself
          already frames the form. Everything in here shares one left rail: the labels, the
          fields, the submit, the Google button, and every helper line.
        */}
        <div className="animate-rise w-full max-w-100">
          {/* Only where the navy panel is not: two logos on one screen is one too many. */}
          <img
            src={logo}
            alt="Blinto"
            width={239}
            height={57}
            className="mx-auto mb-8 h-10 w-auto max-w-full sm:h-12 lg:hidden"
          />

          {/*
            Heading and subtitle share one alignment and one gap. The heading previously
            carried `mb-5` while the paragraph carried `mt-2`, so the space between them was
            the sum of two margins nobody had added up, and the centred heading sat over
            left-aligned text.
          */}
          <div className="flex flex-col gap-2 text-center">
            <h2 className="font-display text-2xl leading-tight font-bold tracking-tight text-ink-900 sm:text-3xl">
              Sign in
            </h2>
            <p className="text-sm leading-relaxed text-ink-500">
              Welcome back. Use your Google account, or an email and password.
            </p>
          </div>

          {pending ? (
            <div
              role="status"
              className="animate-slide-up mt-6 rounded-xl border border-brand-100 bg-brand-50 px-4 py-3.5"
            >
              <p className="text-sm font-bold text-brand-800">Waiting for approval</p>
              <p className="mt-1 text-xs leading-relaxed text-ink-600">
                Your account has been created and an administrator has been notified. You will be
                able to sign in as soon as it is approved.
              </p>
            </div>
          ) : null}

          <form onSubmit={(event) => void onSubmit(event)} className="mt-8 flex flex-col gap-5">
            <div className="flex flex-col gap-4">
              <div className="flex flex-col gap-1.5">
                <label htmlFor={emailId} className={LABEL_CLASS}>
                  Email address
                </label>
                <input
                  id={emailId}
                  type="email"
                  name="email"
                  autoComplete="email"
                  placeholder="you@blinto.co"
                  required
                  className={FIELD_CLASS}
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label htmlFor={passwordId} className={LABEL_CLASS}>
                  Password
                </label>
                <PasswordInput
                  id={passwordId}
                  name="password"
                  autoComplete="current-password"
                  placeholder="Enter your password"
                  required
                  className={FIELD_CLASS}
                />
              </div>
            </div>

            {error ? (
              <p
                role="alert"
                className="animate-slide-up rounded-xl bg-danger-50 px-4 py-3 text-sm font-medium text-danger-700 ring-1 ring-danger-500/20"
              >
                {error}
              </p>
            ) : null}

            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded-lg bg-brand-500 px-8 py-2.5 text-sm font-semibold text-white shadow-brand transition-all duration-200 ease-out hover:-translate-y-px hover:bg-brand-600 hover:shadow-panel active:translate-y-0 disabled:pointer-events-none disabled:opacity-60"
            >
              {submitting ? 'Signing in…' : 'Sign in'}
            </button>
          </form>

          <div className="mt-7 flex items-center gap-3">
            <span className="h-px flex-1 bg-line-300" />
            <span className="text-[10px] font-bold tracking-wider text-ink-400 uppercase">or</span>
            <span className="h-px flex-1 bg-line-300" />
          </div>

          {/*
            Google sits below the password form.

            Both routes are offered, and putting the fields first means the form is what the
            page opens with rather than a single button above an empty gap. The button is still
            on the same left rail as everything above it, and its helper line explains what
            using it does for somebody who has no account yet.
          */}
          <div className="mt-6 flex flex-col gap-2">
            <GoogleSignInButton
              disabled={submitting}
              onCredential={(idToken) => void onGoogleCredential(idToken)}
            />
            <p className="text-xs leading-relaxed text-ink-400">
              New here? Signing in with Google creates your account and sends it for approval.
            </p>
          </div>

          {/*
            Still unimplemented -- a reset needs outgoing email, which is not configured --
            so it is stated as a fact rather than dressed up as a link that goes nowhere.
          */}
          <p className="mt-6 border-t border-line-200 pt-5 text-xs leading-relaxed text-ink-400">
            Forgot your password? Ask an administrator to reset it, or sign in with Google.
          </p>
        </div>
      </section>
    </div>
  );
}
