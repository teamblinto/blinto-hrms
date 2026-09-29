import type { ReactNode } from 'react';

import { cn } from '@/lib/cn';

export interface SettingsTab {
  id: string;
  label: string;
}

export interface TabStripProps {
  tabs: readonly SettingsTab[];
  active: string;
  onChange: (id: string) => void;
  /** What a screen reader announces the strip as. */
  label?: string;
}

/**
 * The section switcher.
 *
 * A real tab list rather than styled buttons: arrow keys move between tabs and only the
 * active one is in the tab order, which is what a keyboard user expects once something
 * announces itself as tabs.
 */
export function TabStrip({
  active,
  label = 'Settings sections',
  onChange,
  tabs,
}: TabStripProps): React.JSX.Element {
  function move(direction: 1 | -1): void {
    const index = tabs.findIndex((tab) => tab.id === active);
    // Wraps, so the ends of the strip are not dead keys.
    const next = tabs[(index + direction + tabs.length) % tabs.length];

    if (next) {
      onChange(next.id);
    }
  }

  return (
    <div
      role="tablist"
      aria-label={label}
      // Scrolls rather than wraps on a narrow screen: a two-line tab strip stops looking
      // like one control, and the horizontal scroll keeps the row intact on a phone. The bar
      // itself is hidden because the strip is only as tall as its buttons, so there was
      // nowhere for it to sit but across them.
      className="scrollbar-none -mx-1 flex gap-1 overflow-x-auto px-1 pb-1"
      onKeyDown={(event) => {
        if (event.key === 'ArrowRight') {
          event.preventDefault();
          move(1);
        } else if (event.key === 'ArrowLeft') {
          event.preventDefault();
          move(-1);
        }
      }}
    >
      {tabs.map((tab) => {
        const selected = tab.id === active;

        return (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={selected}
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(tab.id)}
            className={cn(
              'shrink-0 rounded-xl px-4 py-2 text-sm font-semibold whitespace-nowrap',
              'transition-all duration-200 ease-out',
              selected
                ? 'bg-brand-500 text-white shadow-card'
                : 'text-ink-500 hover:bg-brand-50 hover:text-brand-700',
            )}
          >
            {tab.label}
          </button>
        );
      })}
    </div>
  );
}

export interface SettingsPanelProps {
  title: string;
  description: string;
  action?: ReactNode;
  /** Shown in place of the controls when the signed-in role may only read. */
  readOnlyNote?: string;
  children: ReactNode;
}

/**
 * The frame every settings section sits in, so they share one header rhythm.
 *
 * `readOnlyNote` is a sentence rather than a hidden section. A page that silently omits
 * what you cannot change reads as a page missing a feature; one that says who can change it
 * tells you where to go next.
 */
export function SettingsPanel({
  action,
  children,
  description,
  readOnlyNote,
  title,
}: SettingsPanelProps): React.JSX.Element {
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-display text-lg leading-tight font-bold tracking-tight text-ink-900 sm:text-xl">
            {title}
          </h2>
          <p className="mt-1 max-w-prose text-sm leading-relaxed text-ink-400">{description}</p>
        </div>
        {action ? <div className="shrink-0">{action}</div> : null}
      </div>

      {readOnlyNote ? (
        <p className="rounded-xl border border-line-300 bg-surface-subtle px-4 py-3 text-sm text-ink-500">
          {readOnlyNote}
        </p>
      ) : null}

      {children}
    </div>
  );
}

/** An inline error from a failed save, styled once so every section reports the same way. */
export function SaveError({ message }: { message: string | null }): React.JSX.Element | null {
  return message ? (
    <p role="alert" className="text-sm font-medium text-danger-500">
      {message}
    </p>
  ) : null;
}
