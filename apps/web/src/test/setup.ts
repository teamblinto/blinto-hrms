import '@testing-library/jest-dom/vitest';
import { cleanup, configure } from '@testing-library/react';
import { afterEach } from 'vitest';

/*
 * How long `findBy*` waits before giving up.
 *
 * The default is one second, which is comfortable for a component and tight for the tests
 * here: several render the whole application, and a screen that mounts a router, a session
 * and three queries in jsdom can take most of that on a machine doing anything else. The
 * result was tests that passed alone, passed in a quiet full run, and failed in a busy one --
 * the worst kind, because the failure says nothing about the code.
 *
 * Raised rather than reached for per assertion: it changes only the patience, never what is
 * asserted. A test that passes in a second still passes in a second; one that is genuinely
 * broken still fails, nine seconds later.
 *
 * Raised again, from five seconds, when the dashboard redesign made the application shell
 * heavier: the sidebar and top bar now carry a dozen icon assets, and the dashboard mounts
 * six panels and five queries rather than three. Nothing renders slowly enough to notice in a
 * browser, but twenty-three jsdom workers competing for one machine do — and the symptom was
 * a *different* full-application test timing out on each run, which is precisely the
 * uninformative failure this setting exists to prevent. It stays below the fifteen-second
 * `testTimeout` in `vite.config.ts`, or a slow `findBy*` would spend the whole test budget
 * waiting and report the less useful of the two errors.
 */
configure({ asyncUtilTimeout: 10_000 });

/*
 * jsdom implements no ResizeObserver, and a component that measures itself is not wrong for
 * using one.
 *
 * A stub rather than a real implementation, because jsdom performs no layout either: every
 * element measures zero, so there is nothing for an observer to report and nothing a test
 * could assert about a width. What the stub buys is that the constructor exists, so a
 * component whose whole job is to fit the space it is given can be rendered at all.
 */
if (!('ResizeObserver' in globalThis)) {
  globalThis.ResizeObserver = class {
    observe(): void {
      // Nothing to report: jsdom lays nothing out.
    }

    unobserve(): void {
      // As above.
    }

    disconnect(): void {
      // As above.
    }
  };
}

// Vitest runs without `globals: true`, so Testing Library's automatic cleanup
// hook is never registered — unmount between tests explicitly.
afterEach(() => {
  cleanup();
});
