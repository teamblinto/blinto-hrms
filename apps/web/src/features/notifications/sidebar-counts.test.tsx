import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { App } from '@/app/app';
import { SessionProvider } from '@/features/auth/session-provider';
import { buildUser, mockApi } from '@/test/api-mock';

/** Something unread in every section that carries a badge. */
const COUNTS = {
  unseen: 5,
  unread: 5,
  byCategory: { ATTENDANCE: 1, LEAVE: 2, ANNOUNCEMENT: 0, CALENDAR: 0, WORKFORCE: 3, SYSTEM: 0 },
};

const ROUTES_FOR_COUNTS = {
  '/notifications/counts': COUNTS,
  '/notifications': [],
  // Answered so the mutation *succeeds* and invalidates the counts. Left out, it would 404,
  // the invalidation would never fire, and the "once per visit" test below would pass without
  // ever exercising the guard it claims to test.
  '/notifications/read': {},
  '/notifications/seen': {},
  '/configuration/attendance-policy': null,
  '/configuration/holidays': [],
  '/calendar': [],
  '/calendar/upcoming': [],
  '/announcements': { items: [], total: 0, page: 1, pageSize: 6, totalPages: 1 },
  '/announcements/feed': [],
};

function renderAt(path: string): void {
  mockApi({ user: buildUser('HR'), routes: ROUTES_FOR_COUNTS });

  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });

  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[path]}>
        <SessionProvider>
          <App />
        </SessionProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

/**
 * The URL of a `fetch` call, however it was addressed.
 *
 * Read per type rather than stringified: a `Request` or a `URL` coerces to
 * `[object Object]`, which would silently match nothing and make every assertion below pass.
 */
function urlOf(input: RequestInfo | URL): string {
  if (typeof input === 'string') return input;

  return input instanceof URL ? input.href : input.url;
}

/** The categories the app asked the server to mark read, in call order. */
function markedReadCategories(): string[] {
  return vi
    .mocked(globalThis.fetch)
    .mock.calls.filter(([input]) => urlOf(input).includes('/notifications/read'))
    .flatMap(([, init]) => {
      // The client always sends a JSON string body; anything else is not a call we made.
      const body = init?.body;

      if (typeof body !== 'string') return [];

      const parsed = JSON.parse(body) as { category?: string };

      return parsed.category === undefined ? [] : [parsed.category];
    });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('sidebar unread counts', () => {
  it('shows a count beside each section that has something unread', async () => {
    renderAt('/dashboard');

    const nav = await screen.findByRole('navigation', { name: /main/i });
    // The badge is announced rather than being a bare number, so it is findable by meaning.
    expect(await within(nav).findByLabelText('3 unread')).toBeInTheDocument();
    expect(within(nav).getAllByLabelText('2 unread')).toHaveLength(2);
  });

  it('clears the Workforce count when the Workforce page is opened', async () => {
    const user = userEvent.setup();
    renderAt('/dashboard');

    const nav = await screen.findByRole('navigation', { name: /main/i });
    expect(await within(nav).findByLabelText('3 unread')).toBeInTheDocument();

    await user.click(within(nav).getByRole('link', { name: /workforce/i }));

    // Visiting the page is what retires the number the badge was claiming.
    await waitFor(() => {
      expect(markedReadCategories()).toContain('WORKFORCE');
    });
  });

  it('clears the leave count when Team Operations is opened', async () => {
    const user = userEvent.setup();
    renderAt('/dashboard');

    const nav = await screen.findByRole('navigation', { name: /main/i });
    await within(nav).findByLabelText('3 unread');

    await user.click(within(nav).getByRole('link', { name: /team operations/i }));

    await waitFor(() => {
      expect(markedReadCategories()).toContain('LEAVE');
    });
  });

  it('does not mark anything read from a page with no section of its own', async () => {
    renderAt('/dashboard');

    await screen.findByRole('navigation', { name: /main/i });
    // The dashboard carries no badge, so opening it must not silently retire another
    // section's count -- that would make the numbers disappear without being looked at.
    await waitFor(() => {
      expect(screen.getByRole('navigation', { name: /main/i })).toBeInTheDocument();
    });
    expect(markedReadCategories()).toEqual([]);
  });

  it('asks the server only once per visit, not once per re-render', async () => {
    const user = userEvent.setup();
    renderAt('/dashboard');

    const nav = await screen.findByRole('navigation', { name: /main/i });
    await within(nav).findByLabelText('3 unread');
    await user.click(within(nav).getByRole('link', { name: /workforce/i }));

    await waitFor(() => {
      expect(markedReadCategories()).toContain('WORKFORCE');
    });

    // Marking read invalidates the counts, which re-runs the hook. Without its guard that
    // would loop: clear, refetch, still non-zero in the mock, clear again.
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(markedReadCategories().filter((category) => category === 'WORKFORCE')).toHaveLength(1);
  });
});
