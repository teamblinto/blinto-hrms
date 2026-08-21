import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

import { cn } from '@/lib/cn';

import {
  ToastContext,
  type ToastApi,
  type ToastOptions,
  type ToastRecord,
  type ToastTone,
} from './toast-context';

/**
 * How many stay on screen at once.
 *
 * Three. A fourth pushes the first out of view before it has been read, and a stack tall
 * enough to need scrolling has stopped being a notification and become a list.
 */
const MAX_VISIBLE = 3;

/**
 * How long a toast stays, in milliseconds.
 *
 * Three seconds for every tone. An error is the one case where that is arguably short -- a
 * failure often carries a sentence somebody has to act on -- but every call site that raises
 * an error toast also sets an inline message on the form itself, so the detail survives after
 * the toast has gone. Hovering holds it open, and `durationMs` overrides it per call.
 */
const DEFAULT_MS = 3_000;

/**
 * Tone as a coloured ground rather than an accent on white.
 *
 * The app is white on white -- white cards on a near-white page -- so a white toast with a
 * coloured stripe did not register as having arrived at all. A saturated panel does, and it
 * carries the tone at a glance without the icon having to be read.
 *
 * Every gradient stays in the dark half of its family on purpose. A ramp running into a light
 * tint looks better in isolation and fails where it matters: white text has to clear 4.5:1
 * against *every* point along the gradient, not just the end it started from. These hold white
 * above that for their whole length.
 */
const TONE_STYLE: Record<ToastTone, { panel: string; label: string }> = {
  success: {
    panel: 'bg-linear-to-br from-[#0a5f49] to-[#0d7a5e]',
    label: 'Success',
  },
  error: {
    panel: 'bg-linear-to-br from-[#7f1d1d] to-[#ba1a1a]',
    label: 'Error',
  },
  info: {
    panel: 'bg-linear-to-br from-brand-800 to-brand-600',
    label: 'Notice',
  },
};

/** Drawn rather than imported: three glyphs is less weight than three SVG assets. */
function ToneIcon({ tone }: { tone: ToastTone }): React.JSX.Element {
  const path =
    tone === 'success'
      ? 'm5 13 4 4L19 7'
      : tone === 'error'
        ? 'M12 8v5m0 3.5v.5M10.3 3.9 2.5 17.4A1.8 1.8 0 0 0 4 20h16a1.8 1.8 0 0 0 1.5-2.6L13.7 3.9a1.8 1.8 0 0 0-3.4 0Z'
        : 'M12 8h.01M11 12h1v5h1';

  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      width={15}
      height={15}
      fill="none"
      stroke="currentColor"
      strokeWidth={2.4}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={path} />
      {tone === 'info' ? <circle cx="12" cy="12" r="9" strokeWidth={1.8} /> : null}
    </svg>
  );
}

export interface ToastProviderProps {
  children: ReactNode;
}

/**
 * Application-wide confirmations.
 *
 * The problem this solves: most actions here are a request that succeeds and then changes
 * something the person cannot see. Approving leave removes a row; submitting a request adds
 * one further down a list; saving settings changes a screen nobody is looking at any more. In
 * every case the interaction completed and the only evidence was the absence of an error, so
 * the honest reading of the interface was "nothing happened".
 *
 * The dismiss countdown pauses while the pointer is over the stack, so a toast cannot expire
 * mid-sentence while it is being read -- and the bar showing the time left pauses with it, so
 * the two can never tell different stories.
 */
export function ToastProvider({ children }: ToastProviderProps): React.JSX.Element {
  const [toasts, setToasts] = useState<ToastRecord[]>([]);
  const [paused, setPaused] = useState(false);
  const nextId = useRef(0);
  const pausedAt = useRef<number | null>(null);

  const dismiss = useCallback((id: number) => {
    setToasts((current) => current.filter((toast) => toast.id !== id));
  }, []);

  const push = useCallback((tone: ToastTone, title: string, options?: ToastOptions) => {
    nextId.current += 1;

    const record: ToastRecord = {
      ...options,
      id: nextId.current,
      title,
      tone,
      expiresAt: Date.now() + (options?.durationMs ?? DEFAULT_MS),
    };

    setToasts((current) => [...current, record].slice(-MAX_VISIBLE));
  }, []);

  /*
   * One sweep for the whole stack, and it only runs while nothing is paused.
   *
   * A timer per toast was the first attempt and it was wrong: `setTimeout` cannot be paused,
   * so a toast expired on schedule no matter how long somebody had been reading it. The
   * dependency list here is deliberately just `paused` -- depending on `toasts` would restart
   * the sweep on every push and, because the sweep itself sets state, loop.
   */
  useEffect(() => {
    if (paused) {
      pausedAt.current = Date.now();

      return undefined;
    }

    if (pausedAt.current !== null) {
      const heldFor = Date.now() - pausedAt.current;
      pausedAt.current = null;
      // Every deadline moves out by the time spent paused, so nothing loses the seconds it
      // was being read for.
      setToasts((current) =>
        current.map((toast) => ({ ...toast, expiresAt: toast.expiresAt + heldFor })),
      );
    }

    const sweep = setInterval(() => {
      const now = Date.now();
      setToasts((current) =>
        // The same array is returned when nothing is due, so an idle stack costs no renders.
        current.some((toast) => toast.expiresAt <= now)
          ? current.filter((toast) => toast.expiresAt > now)
          : current,
      );
    }, 250);

    return () => clearInterval(sweep);
  }, [paused]);

  const api = useMemo<ToastApi>(
    () => ({
      success: (title, options) => push('success', title, options),
      error: (title, options) => push('error', title, options),
      info: (title, options) => push('info', title, options),
      dismiss,
    }),
    [dismiss, push],
  );

  return (
    <ToastContext value={api}>
      {children}

      {createPortal(
        <div
          /*
           * Top right, and full width on a phone where there is no room to float.
           *
           * `pointer-events-none` on the container with `auto` on each toast is what keeps the
           * space around the stack clickable -- otherwise an invisible strip across the top of
           * the page would swallow clicks on the header beneath it, including the notification
           * bell that sits in that exact corner.
           */
          className="pointer-events-none fixed inset-x-0 top-0 z-60 flex flex-col items-center gap-2.5 p-3 sm:inset-x-auto sm:right-0 sm:items-end sm:p-5"
          onMouseEnter={() => setPaused(true)}
          onMouseLeave={() => setPaused(false)}
          onFocus={() => setPaused(true)}
          onBlur={() => setPaused(false)}
        >
          {toasts.map((toast) => {
            const style = TONE_STYLE[toast.tone];

            return (
              <div
                key={toast.id}
                /*
                 * An error interrupts; a confirmation waits its turn. `alert` is assertive and
                 * cuts across whatever a screen reader is saying, which is right for a failure
                 * and rude for "Saved".
                 */
                role={toast.tone === 'error' ? 'alert' : 'status'}
                className={cn(
                  'animate-scale-in pointer-events-auto w-full max-w-100 overflow-hidden rounded-xl',
                  // A hairline of light rather than a darker border: on a saturated panel a
                  // dark edge reads as grime, where white reads as a lifted card.
                  'shadow-float ring-1 ring-white/15',
                  style.panel,
                )}
              >
                <div className="flex items-start gap-3 px-4 py-3.5">
                  <span
                    aria-hidden="true"
                    className="mt-px flex size-6 shrink-0 items-center justify-center rounded-full bg-white/15 text-white"
                  >
                    <ToneIcon tone={toast.tone} />
                  </span>

                  <span className="min-w-0 flex-1">
                    {/* Named for a screen reader, which cannot see that the panel is red. */}
                    <span className="sr-only">{`${style.label}: `}</span>
                    <span className="block text-sm font-bold text-white">{toast.title}</span>
                    {toast.description ? (
                      // White at 80%, not a fixed grey: a grey chosen against the green ground
                      // goes muddy on the red one, where a translucent white tints itself.
                      <span className="mt-0.5 block text-xs leading-relaxed text-white/80">
                        {toast.description}
                      </span>
                    ) : null}
                  </span>

                  <button
                    type="button"
                    aria-label={`Dismiss: ${toast.title}`}
                    onClick={() => dismiss(toast.id)}
                    className="-mt-0.5 shrink-0 rounded-lg p-1 text-white/70 transition-colors duration-150 hover:bg-white/15 hover:text-white"
                  >
                    <svg
                      aria-hidden="true"
                      viewBox="0 0 24 24"
                      width={14}
                      height={14}
                      fill="none"
                      stroke="currentColor"
                      strokeWidth={2.4}
                      strokeLinecap="round"
                    >
                      <path d="M6 6l12 12M18 6 6 18" />
                    </svg>
                  </button>
                </div>

                {/*
                  The time left, draining left to right.

                  `animation-play-state` is what keeps it honest while hovered: the dismissal
                  pauses by pushing its deadline out, and pausing the bar in the same breath
                  means the two can never disagree about how long is left. The duration is
                  inline because it belongs to this toast, and a caller can override it.
                */}
                <div aria-hidden="true" className="h-0.75 w-full bg-black/15">
                  <div
                    className="toast-timer h-full origin-left bg-white/75"
                    style={{
                      animation: `toast-timer ${String(toast.durationMs ?? DEFAULT_MS)}ms linear forwards`,
                      animationPlayState: paused ? 'paused' : 'running',
                    }}
                  />
                </div>
              </div>
            );
          })}
        </div>,
        document.body,
      )}
    </ToastContext>
  );
}
