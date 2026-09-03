import { useEffect, useRef, useState } from 'react';

import { cn } from '@/lib/cn';

import { fittedWidth } from './google-button-width';

/** Google Identity Services, loaded from Google's CDN and attached to `window`. */
const GSI_SRC = 'https://accounts.google.com/gsi/client';

interface CredentialResponse {
  credential?: string;
}

interface GoogleIdentityServices {
  accounts: {
    id: {
      initialize: (options: {
        client_id: string;
        callback: (response: CredentialResponse) => void;
        cancel_on_tap_outside?: boolean;
      }) => void;
      renderButton: (parent: HTMLElement, options: Record<string, unknown>) => void;
    };
  };
}

declare global {
  interface Window {
    google?: GoogleIdentityServices;
  }
}

/**
 * Loads the Google script once, however many components ask for it.
 *
 * Resolved as a module-level promise rather than per-component state: two buttons on one
 * page would otherwise each append a tag, and the second would race the first.
 */
let loader: Promise<void> | null = null;

function loadGoogleScript(): Promise<void> {
  loader ??= new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(`script[src="${GSI_SRC}"]`);

    if (existing) {
      resolve();
      return;
    }

    const script = document.createElement('script');
    script.src = GSI_SRC;
    script.async = true;
    script.onload = () => {
      resolve();
    };
    script.onerror = () => {
      // Reset so a later attempt can retry rather than inheriting a permanently failed
      // promise -- this fires when the network is down, which is usually temporary.
      loader = null;
      reject(new Error('Could not load Google sign-in.'));
    };

    document.head.append(script);
  });

  return loader;
}

export interface GoogleSignInButtonProps {
  /** Receives the identity token. The caller posts it to the API. */
  onCredential: (idToken: string) => void;
  disabled?: boolean;
}

/**
 * Google's own rendered button.
 *
 * Google renders it into a container we provide rather than us styling our own: the mark,
 * the wording, and the sizing are all covered by their branding terms, and a hand-built
 * lookalike is the usual way an integration ends up non-compliant.
 *
 * Nothing renders when no client ID is configured. The build ships with the ID in it, so
 * an absent one means this deployment does not use Google -- and an inert button would be
 * worse than none.
 */
export function GoogleSignInButton({
  onCredential,
  disabled = false,
}: GoogleSignInButtonProps): React.JSX.Element | null {
  const container = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  /** Null until the container has been measured, which is what the button is sized from. */
  const [buttonWidth, setButtonWidth] = useState<number | null>(null);
  const clientId = import.meta.env.VITE_GOOGLE_CLIENT_ID;

  // Held in a ref so the effect below does not re-run -- and re-render Google's button --
  // every time the parent passes a new closure. Assigned in an effect rather than during
  // render, which is the only point at which writing to a ref is safe.
  const callback = useRef(onCredential);

  useEffect(() => {
    callback.current = onCredential;
  }, [onCredential]);

  /*
   * Measures the space the button has, and keeps measuring.
   *
   * This is the fix for a page that opened on a phone looking zoomed in. The width below was
   * pinned to 400 -- Google's maximum, chosen to match the form column on a desktop -- and a
   * 360px phone gives this column about 320. A 400px child cannot shrink, so the page came
   * out wider than the screen and the browser scaled the whole thing down to fit, which is
   * what "zoomed in" actually was. Nothing else on the sign-in screen has a fixed width, so
   * this was the only thing holding the page open.
   *
   * A ResizeObserver rather than a one-off read, because the column changes width on a
   * rotation, on a desktop resize, and at the `lg` breakpoint where the brand panel appears
   * and takes 38% of the page with it.
   */
  useEffect(() => {
    const node = container.current;

    if (!node) {
      return;
    }

    const measure = (): void => {
      // The container is a block-level flex box, so its width is its parent's and cannot be
      // pushed out by the button inside it -- which is what makes observing it stable.
      const available = node.clientWidth;

      if (available > 0) {
        setButtonWidth((current) => {
          const next = fittedWidth(available);

          return current === next ? current : next;
        });
      }
    };

    measure();

    const observer = new ResizeObserver(measure);
    observer.observe(node);

    return () => {
      observer.disconnect();
    };
  }, []);

  useEffect(() => {
    if (!clientId || buttonWidth === null) {
      return;
    }

    let cancelled = false;

    loadGoogleScript()
      .then(() => {
        if (cancelled || !container.current || !window.google) {
          return;
        }

        window.google.accounts.id.initialize({
          client_id: clientId,
          callback: (response) => {
            if (response.credential) {
              callback.current(response.credential);
            }
          },
        });

        // Google appends its own markup, so anything from a previous width is cleared
        // first: re-rendering without this leaves two buttons stacked up.
        container.current.replaceChildren();

        window.google.accounts.id.renderButton(container.current, {
          theme: 'outline',
          size: 'large',
          text: 'continue_with',
          shape: 'rectangular',
          // Measured rather than fixed. It still fills the form column on a desktop, where
          // that column is 400px or wider -- a narrower button beside full-width fields is
          // the detail that makes a sign-in screen look assembled from parts -- and on a
          // phone it is the width of the column instead of overflowing the screen.
          width: buttonWidth,
        });
      })
      .catch(() => {
        if (!cancelled) {
          setFailed(true);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [clientId, buttonWidth]);

  if (!clientId) {
    /*
     * Nothing is rendered, but the reason is logged.
     *
     * `VITE_GOOGLE_CLIENT_ID` is baked in at build time, so a container built without it can
     * never show this button however the server is configured afterwards. Returning `null`
     * silently is what made that undiagnosable in production: the button was simply absent,
     * with nothing anywhere to say why. The console line is for whoever is looking at a
     * deployment that "lost" its Google sign-in.
     */
    console.warn(
      'Google sign-in is hidden: VITE_GOOGLE_CLIENT_ID was empty when this build was made. ' +
        'It is a build argument, not a runtime setting, so the web image has to be rebuilt with it.',
    );

    return null;
  }

  if (failed) {
    return (
      <p role="alert" className="text-base text-danger-500">
        Google sign-in could not load. Check your connection, or sign in with a password.
      </p>
    );
  }

  // `pointer-events-none` rather than unmounting: Google owns the markup inside, so
  // removing it while a sign-in is in flight would tear out the iframe mid-request.
  // `justify-start`, not centre. Google clamps its own button width and adds its own
  // margins, so a centred iframe drifts a few pixels off the left edge of the fields and the
  // helper text beneath it -- which is exactly the kind of near-miss that reads as sloppy.
  // Anchoring the left edge makes the whole column share one rail.
  return (
    <div
      ref={container}
      // `max-w-full` and the clipping are a guard rather than the fix: the width is measured
      // above, and this makes certain that if it is ever wrong again the button is cropped
      // instead of the page being scaled down to fit it.
      className={cn(
        'flex max-w-full justify-start overflow-hidden',
        disabled && 'pointer-events-none opacity-60',
      )}
    />
  );
}
