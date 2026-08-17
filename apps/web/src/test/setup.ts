import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';

// Vitest runs without `globals: true`, so Testing Library's automatic cleanup
// hook is never registered — unmount between tests explicitly.
afterEach(() => {
  cleanup();
});
