import type { LeaveRequest, Notification } from '@repo/types';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { App } from '@/app/app';
import { SessionProvider } from '@/features/auth/session-provider';
import { buildUser, LEAVE_REQUEST_POLICY_DEFAULTS, LEAVE_TYPES, mockApi } from '@/test/api-mock';

/** A leave request of the reader's own, as My Leaves lists it. */
const OWN_REQUEST_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
/** Somebody else's, which only Employee Leaves lists. */
const OTHER_REQUEST_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

function buildLeaveNotification(id: string, entityId: string, title: string): Notification {
  return {
    id,
    category: 'LEAVE',
    type: 'LEAVE_APPROVED',
    title,
    body: null,
    entityType: 'leave_request',
    entityId,
    actor: null,
    seenAt: null,
    readAt: null,
    createdAt: '2026-09-23T04:00:00.000Z',
  };
}

function buildOwnRequest(): LeaveRequest {
  return {
    id: OWN_REQUEST_ID,
    employee: {
      id: buildUser('HR').id,
      employeeId: 'EMP-0002',
      employeeCode: 'BLT-0002',
      firstName: 'Imran',
      lastName: 'Hossain',
      fullName: 'Imran Hossain',
      designation: 'UI/UX Designer',
      department: 'Design',
      avatarUrl: null,
    },
    leaveTypeId: LEAVE_TYPES[0]!.id,
    leaveTypeName: 'Annual Leave',
    color: '#0048b5',
    leaveYear: 2026,
    startDate: '2026-10-05',
    endDate: '2026-10-05',
    requestedDays: 1,
    urgency: 'REGULAR',
    reason: 'Errand',
    status: 'APPROVED',
    appliedAt: '2026-09-23T03:00:00.000Z',
    reviewedBy: null,
    reviewedAt: null,
    reviewComment: null,
    cancellation: null,
    days: [],
    ...LEAVE_REQUEST_POLICY_DEFAULTS,
  };
}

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

function renderAt(path: string, routes: Record<string, unknown> = {}): void {
  mockApi({ user: buildUser('HR'), routes: { ...ROUTES_FOR_COUNTS, ...routes } });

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

/** The individual notifications the app asked the server to mark read, in call order. */
function markedReadIds(): string[] {
  return vi
    .mocked(globalThis.fetch)
    .mock.calls.filter(([input]) => urlOf(input).includes('/notifications/read'))
    .flatMap(([, init]) => {
      const body = init?.body;

      if (typeof body !== 'string') return [];

      return (JSON.parse(body) as { ids?: string[] }).ids ?? [];
    });
}

/** Long enough for an effect that was going to fire to have fired. */
async function settle(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 150));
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

  it('no longer retires the leave count from Team Operations', async () => {
    /*
     * It used to, back when the approval queue was on this page. The queue has moved to
     * Employee Leaves, so clearing from here marked requests read that this page never
     * showed -- and because marking read also marks seen, the bell badge went with them.
     */
    const user = userEvent.setup();
    renderAt('/dashboard');

    const nav = await screen.findByRole('navigation', { name: /main/i });
    await within(nav).findByLabelText('3 unread');

    await user.click(within(nav).getByRole('link', { name: /team operations/i }));

    // The page has loaded once it has asked for the figures it is made of.
    await waitFor(() => {
      expect(
        vi
          .mocked(globalThis.fetch)
          .mock.calls.some(([input]) => urlOf(input).includes('/dashboard/team')),
      ).toBe(true);
    });
    await settle();

    expect(markedReadCategories()).not.toContain('LEAVE');
  });

  it('retires only the leave notifications for the requests a page shows', async () => {
    /*
     * The bug this replaced a category-wide clear to fix. An HR user opening their own
     * Leaves page marked every leave notification in the organisation as read and seen, so
     * requests they had never been shown stopped being counted anywhere -- no bell badge, no
     * sidebar number. Reading your own leave now retires news about your own leave, and
     * nothing else.
     */
    renderAt('/leaves', {
      '/notifications': [
        buildLeaveNotification('n-own', OWN_REQUEST_ID, 'Your Annual Leave was approved'),
        buildLeaveNotification('n-other', OTHER_REQUEST_ID, 'Nusrat requested 2 days'),
      ],
      '/leave/requests': {
        items: [buildOwnRequest()],
        total: 1,
        page: 1,
        pageSize: 3,
        totalPages: 1,
      },
    });

    await waitFor(() => {
      expect(markedReadIds()).toContain('n-own');
    });
    await settle();

    expect(markedReadIds()).not.toContain('n-other');
    expect(markedReadCategories()).toEqual([]);
  });

  it('counts the leave waiting on you beside Employee Leaves', async () => {
    /*
     * Work rather than news, and the distinction matters: the notification counts beside the
     * other sections are retired by reading them, so an HR user who had glanced at their own
     * Leaves page was shown nothing at all about the people still waiting on a decision.
     * This number comes from the queue itself and goes when the queue does.
     */
    renderAt('/dashboard', {
      '/leave/requests/pending': [buildOwnRequest(), buildOwnRequest()],
    });

    const nav = await screen.findByRole('navigation', { name: /main/i });
    const employeeLeaves = await within(nav).findByRole('link', { name: /employee leaves/i });

    expect(await within(employeeLeaves).findByLabelText('2 waiting')).toBeInTheDocument();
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
