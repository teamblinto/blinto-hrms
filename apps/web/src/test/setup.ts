import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';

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
