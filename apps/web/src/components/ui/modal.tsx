import { type ReactNode, useEffect, useId, useRef } from 'react';
import { createPortal } from 'react-dom';

import closeIcon from '@/assets/icons/close.svg';
import { cn } from '@/lib/cn';

import { IconButton } from './button';
import { Icon } from './icon';

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export type ModalSize = 'sm' | 'md' | 'lg';

/**
 * Panel widths.
 *
 * `min()` against the viewport rather than a bare pixel cap: at 200% zoom a 720px dialog is
 * wider than the window, and the `sm:p-4` gutter around it stops being a gutter. The pixel
 * value still wins on any ordinary screen.
 */
const SIZES: Record<ModalSize, string> = {
  lg: 'sm:max-w-[min(720px,calc(100vw-2rem))]',
  md: 'sm:max-w-[min(620px,calc(100vw-2rem))]',
  sm: 'sm:max-w-[min(500px,calc(100vw-2rem))]',
};

export interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  description?: ReactNode;
  /** Optional leading badge/icon shown left of the title. */
  icon?: ReactNode;
  footer?: ReactNode;
  size?: ModalSize;
  children: ReactNode;
  className?: string;
}

/**
 * Accessible dialog: rendered in a portal, closes on Escape or backdrop click,
 * traps Tab within the panel, and restores focus to the opener on close.
 */
export function Modal({
  children,
  className,
  description,
  footer,
  icon,
  onClose,
  open,
  size = 'md',
  title,
}: ModalProps): React.JSX.Element | null {
  const panelRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const descriptionId = useId();

  useEffect(() => {
    if (!open) return undefined;

    const opener = document.activeElement as HTMLElement | null;
    const { overflow } = document.body.style;
    document.body.style.overflow = 'hidden';

    panelRef.current?.querySelector<HTMLElement>(FOCUSABLE)?.focus();

    function onKeyDown(event: KeyboardEvent): void {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
        return;
      }

      if (event.key !== 'Tab') return;

      const focusable = [...(panelRef.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? [])];
      if (focusable.length === 0) return;

      const first = focusable[0]!;
      const last = focusable.at(-1)!;

      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }

    document.addEventListener('keydown', onKeyDown);

    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = overflow;
      opener?.focus?.();
    };
  }, [onClose, open]);

  if (!open) return null;

  return createPortal(
    // `items-end` on a phone so the panel rises from the bottom edge, which is where a
    // thumb is: a dialog centred on a tall screen puts its buttons out of reach.
    <div className="animate-fade-in fixed inset-0 z-50 flex items-end justify-center overflow-y-auto bg-ink-900/50 p-0 backdrop-blur-sm sm:items-center sm:p-4">
      <button
        type="button"
        aria-label="Close dialog"
        tabIndex={-1}
        onClick={onClose}
        className="absolute inset-0 cursor-default"
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descriptionId : undefined}
        className={cn(
          // Scales up from 97% as it fades, which reads as the dialog coming forward from
          // the page rather than being pasted over it. The backdrop blurs at the same time,
          // so the page behind visibly recedes.
          // Square-bottomed and full-width on a phone, since it meets the screen edge there;
          // a floating rounded card from `sm` up.
          'animate-scale-in relative z-10 mt-auto w-full overflow-hidden rounded-t-2xl bg-white shadow-float sm:my-auto sm:rounded-2xl',
          /*
           * A column with a bounded height, which is the fix for a real bug: the cap used to
           * sit on the body alone, so a tall form produced a panel of body + header + footer
           * that overflowed the screen and pushed Save and Cancel off the bottom edge, out of
           * reach. Capping the panel and letting only the body scroll keeps the buttons on
           * screen at any height -- including a short window, or a page zoomed to 200%.
           *
           * `dvh` rather than `vh` because a phone browser's `vh` ignores its own address bar,
           * which is how a dialog ends up taller than the space it actually has.
           */
          'flex max-h-[94dvh] flex-col sm:max-h-[88dvh]',
          SIZES[size],
          className,
        )}
      >
        <header className="flex shrink-0 items-start gap-3 border-b border-line-200 bg-surface-muted px-4 py-4 sm:px-6 sm:py-5">
          {icon}
          <div className="min-w-0 flex-1">
            <h2
              id={titleId}
              // Steps down on a phone: 22px over two lines eats a third of a short dialog.
              className="font-display text-lg leading-snug font-bold tracking-tight text-ink-900 sm:text-[22px] sm:leading-[1.4]"
            >
              {title}
            </h2>
            {description ? (
              <p id={descriptionId} className="mt-1 text-sm leading-relaxed text-ink-400">
                {description}
              </p>
            ) : null}
          </div>
          <IconButton label="Close" onClick={onClose} className="-mt-1 -mr-2">
            <Icon src={closeIcon} size={16} />
          </IconButton>
        </header>

        {/*
          The only part that scrolls. `min-h-0` is what makes that work: a flex child defaults
          to a minimum of its content, so without it the body refuses to shrink and pushes the
          footer out of the panel instead of scrolling.
        */}
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-5 sm:px-6 sm:py-6">{children}</div>

        {footer ? (
          <footer className="flex shrink-0 flex-wrap items-center justify-end gap-3 border-t border-line-200 bg-surface-muted px-4 py-3.5 sm:px-6 sm:py-4">
            {footer}
          </footer>
        ) : null}
      </div>
    </div>,
    document.body,
  );
}
