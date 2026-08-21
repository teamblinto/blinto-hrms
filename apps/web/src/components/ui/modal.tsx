import { type ReactNode, useEffect, useId, useRef } from 'react';
import { createPortal } from 'react-dom';

import closeIcon from '@/assets/icons/close.svg';
import { cn } from '@/lib/cn';

import { IconButton } from './button';
import { Icon } from './icon';

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export type ModalSize = 'sm' | 'md' | 'lg';

const SIZES: Record<ModalSize, string> = {
  lg: 'max-w-[720px]',
  md: 'max-w-[620px]',
  sm: 'max-w-[500px]',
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
          SIZES[size],
          className,
        )}
      >
        <header className="flex items-start gap-3 border-b border-line-200 bg-surface-muted px-4 py-4 sm:px-6 sm:py-5">
          {icon}
          <div className="min-w-0 flex-1">
            <h2
              id={titleId}
              className="font-display text-[22px] leading-[1.4] font-bold tracking-tight text-ink-900"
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

        {/* Taller on a phone: 70vh of a 667px screen is 467px, which cannot hold a form. */}
        <div className="max-h-[78vh] overflow-y-auto px-4 py-5 sm:max-h-[70vh] sm:px-6 sm:py-6">
          {children}
        </div>

        {footer ? (
          <footer className="flex flex-wrap items-center justify-end gap-3 border-t border-line-200 bg-surface-muted px-4 py-3.5 sm:px-6 sm:py-4">
            {footer}
          </footer>
        ) : null}
      </div>
    </div>,
    document.body,
  );
}
