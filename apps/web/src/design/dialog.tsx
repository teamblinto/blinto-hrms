import { type FormEventHandler, type ReactNode, useEffect, useId, useRef } from 'react';
import { createPortal } from 'react-dom';

import { cn } from '@/lib/cn';

import { Icon } from './icons';

const FOCUSABLE = 'a[href],button,input,select,textarea';

/** Open modals; the app root is inert and the page does not scroll while any is open. */
let openCount = 0;

function lockPage(): () => void {
  openCount += 1;
  const root = document.getElementById('root');
  if (root) root.inert = true;
  document.body.style.overflow = 'hidden';

  return () => {
    openCount -= 1;
    if (openCount === 0) {
      if (root) root.inert = false;
      document.body.style.overflow = '';
    }
  };
}

const visible = (el: HTMLElement): boolean =>
  !el.closest('[hidden]') &&
  !(el as HTMLButtonElement).disabled &&
  el.tabIndex >= 0 &&
  (el as HTMLInputElement).type !== 'hidden';

export interface DialogFrameProps {
  onClose: () => void;
  /** Classes of the panel, e.g. `dlg wide`, `dlg ask`, `dlg npop`. */
  className: string;
  /** Classes added to the backdrop, e.g. `clear` for the notifications panel. */
  backClassName?: string;
  role?: 'dialog' | 'alertdialog';
  labelledBy?: string;
  label?: string;
  describedBy?: string;
  children: ReactNode;
}

/**
 * The modal mechanics of `.back > .dlg` (ui.js:127, app.js:44-48, 106-115): portal to the body,
 * the app made inert, body scroll locked, focus moved in (first field, else date button,
 * else first button) and trapped, Escape and a backdrop click close, focus restored on close.
 * Phones get the bottom sheet from CSS.
 */
export function DialogFrame({
  onClose,
  className,
  backClassName,
  role = 'dialog',
  labelledBy,
  label,
  describedBy,
  children,
}: DialogFrameProps): React.JSX.Element {
  const panel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    const unlock = lockPage();
    const p = panel.current;
    const first =
      p?.querySelector<HTMLElement>('.inp:not([type=hidden]):not(.selnative)') ??
      p?.querySelector<HTMLElement>('.selbtn, .dpbtn') ??
      p?.querySelector<HTMLElement>('button');
    first?.focus();

    return () => {
      unlock();
      if (opener?.isConnected) opener.focus();
    };
  }, []);

  return createPortal(
    <div
      className={cn('back', backClassName)}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          // Only the dialog closes; the drawer and account menu stay (app.js:108).
          e.preventDefault();
          e.stopPropagation();
          onClose();
          return;
        }
        if (e.key !== 'Tab' || !panel.current) return;
        const f = [...panel.current.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(visible);
        const head = f[0];
        const tail = f[f.length - 1];
        if (!head || !tail) return;
        if (e.shiftKey && document.activeElement === head) {
          e.preventDefault();
          tail.focus();
        } else if (!e.shiftKey && document.activeElement === tail) {
          e.preventDefault();
          head.focus();
        }
      }}
    >
      <div
        ref={panel}
        className={className}
        role={role}
        aria-modal="true"
        aria-labelledby={labelledBy}
        aria-label={label}
        aria-describedby={describedBy}
      >
        {children}
      </div>
    </div>,
    document.body,
  );
}

export interface DialogProps {
  title: string;
  sub?: string;
  wide?: boolean;
  onClose: () => void;
  onSubmit?: FormEventHandler<HTMLFormElement>;
  /** Footer buttons, e.g. Cancel and the primary action. */
  footer?: ReactNode;
  children: ReactNode;
}

/** `dialog(title, body, foot, {wide, sub})` (ui.js:127): header, a form body and a footer. */
export function Dialog({
  title,
  sub,
  wide,
  onClose,
  onSubmit,
  footer,
  children,
}: DialogProps): React.JSX.Element {
  const titleId = useId();

  return (
    <DialogFrame onClose={onClose} className={cn('dlg', wide && 'wide')} labelledBy={titleId}>
      <header>
        <div>
          <h2 id={titleId}>{title}</h2>
          {sub ? <p>{sub}</p> : null}
        </div>
        <button type="button" className="iconbtn" aria-label="Close" onClick={onClose}>
          <Icon name="close" />
        </button>
      </header>
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          onSubmit?.(e);
        }}
      >
        <div className="body">{children}</div>
        {footer ? <footer>{footer}</footer> : null}
      </form>
    </DialogFrame>
  );
}
