import type { Announcement, CompanyEvent, PaginatedResponse } from '@repo/types';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { App } from '@/app/app';
import { SessionProvider } from '@/features/auth/session-provider';
import { buildUser, mockApi, requestedUrl } from '@/test/api-mock';

function announcement(overrides: Partial<Announcement> = {}): Announcement {
  return {
    id: 'a1a1a1a1-1111-4111-8111-111111111111',
    title: 'Office closed today',
    category: 'GENERAL',
    body: 'The office is closed for maintenance.',
    summary: 'The office is closed for maintenance.',
    audienceScope: 'ALL',
    departmentId: null,
    audienceLabel: 'All Employees',
    status: 'LIVE',
    publishAt: '2026-09-29T03:00:00.000Z',
    effectiveFrom: null,
    effectiveUntil: null,
    lifecycle: 'CURRENT',
    archivedAt: null,
    createdBy: null,
    createdAt: '2026-09-29T03:00:00.000Z',
    updatedAt: '2026-09-29T03:00:00.000Z',
    ...overrides,
  };
}

function companyEvent(overrides: Partial<CompanyEvent> = {}): CompanyEvent {
  return {
    id: 'e1e1e1e1-1111-4111-8111-111111111111',
    title: 'Company picnic',
    description: null,
    startDate: '2026-10-05',
    endDate: '2026-10-05',
    startTime: null,
    endTime: null,
    location: 'Hatirjheel',
    visibilityScope: 'ALL',
    departmentId: null,
    audienceLabel: 'All Departments',
    lifecycle: 'UPCOMING',
    cancelledAt: null,
    createdBy: null,
    createdAt: '2026-09-20T03:00:00.000Z',
    ...overrides,
  };
}

function page<T>(items: T[]): PaginatedResponse<T> {
  return { items, total: items.length, page: 1, pageSize: 10, totalPages: 1 };
}

function renderAt(path: string, routes: Record<string, unknown> = {}): void {
  mockApi({ user: buildUser('EMPLOYEE'), routes });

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

/** Every request made to one path, as URLs, so the query string can be read. */
function requestsTo(path: string): URL[] {
  return vi
    .mocked(fetch)
    .mock.calls.map(([url]) => new URL(requestedUrl(url), 'http://localhost'))
    .filter((url) => url.pathname === `/api/v1${path}`);
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('the dashboard', () => {
  it('reads announcements from the server’s current-and-upcoming feed, not the full list', async () => {
    renderAt('/dashboard', {
      '/announcements/feed': [
        announcement(),
        announcement({
          id: 'a2a2a2a2-2222-4222-8222-222222222222',
          title: 'Team meeting',
          effectiveFrom: '2026-09-30',
          lifecycle: 'UPCOMING',
        }),
      ],
    });

    expect(await screen.findByText('Office closed today')).toBeInTheDocument();
    expect(screen.getByText('Team meeting')).toBeInTheDocument();
    // An upcoming one says when it is about, so it is not mistaken for today's news.
    expect(screen.getByText(/Upcoming · 30 Sept 2026/)).toBeInTheDocument();

    // Past announcements are the server's to exclude: the dashboard never asks for the list
    // that would contain them.
    expect(requestsTo('/announcements/feed').length).toBeGreaterThan(0);
    expect(requestsTo('/announcements')).toHaveLength(0);
  });

  it('asks only for current and upcoming events', async () => {
    renderAt('/dashboard', { '/calendar/events': page([companyEvent()]) });

    expect(await screen.findByRole('heading', { name: 'Upcoming Events' })).toBeInTheDocument();
    expect(await screen.findByText('Company picnic')).toBeInTheDocument();

    const [request] = requestsTo('/calendar/events');
    expect(request?.searchParams.get('lifecycle')).toBe('CURRENT,UPCOMING');
  });

  it('links to the full lists, where past items are kept', async () => {
    const user = userEvent.setup();
    renderAt('/dashboard', { '/announcements': page([]) });

    await user.click(await screen.findByRole('button', { name: 'View All Announcements' }));

    expect(await screen.findByRole('heading', { name: 'Announcements' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Past' })).toBeInTheDocument();
  });
});

describe('the announcement history', () => {
  it('asks the server for past announcements on the Past tab and labels them', async () => {
    const user = userEvent.setup();
    renderAt('/announcements', {
      '/announcements': page([
        announcement({
          title: 'Previous holiday notice',
          effectiveFrom: '2026-09-20',
          lifecycle: 'PAST',
        }),
      ]),
    });

    await user.click(await screen.findByRole('tab', { name: 'Past' }));

    const table = await screen.findByRole('table', { name: 'Announcements' });
    expect(await within(table).findByText('Previous holiday notice')).toBeInTheDocument();
    expect(within(table).getByText('Past')).toBeInTheDocument();
    expect(within(table).getByText(/For 20 Sept 2026/)).toBeInTheDocument();
    expect(
      requestsTo('/announcements').some((url) => url.searchParams.get('lifecycle') === 'PAST'),
    ).toBe(true);
  });

  it('opens on the tab named in the URL', async () => {
    renderAt('/announcements?when=upcoming', { '/announcements': page([]) });

    expect(await screen.findByRole('tab', { name: 'Upcoming' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await screen.findByText('No upcoming announcements');
  });
});

describe('the event history', () => {
  it('lists events with where each stands, past ones included', async () => {
    renderAt('/events', {
      '/calendar/events': page([
        companyEvent(),
        companyEvent({
          id: 'e2e2e2e2-2222-4222-8222-222222222222',
          title: 'Previous team event',
          startDate: '2026-09-22',
          endDate: '2026-09-22',
          lifecycle: 'PAST',
        }),
      ]),
    });

    const table = await screen.findByRole('table', { name: 'Company events' });
    // The table frame renders before its rows arrive, so wait for the rows themselves.
    expect(await within(table).findByText('Company picnic')).toBeInTheDocument();
    expect(within(table).getByText('Upcoming')).toBeInTheDocument();
    expect(within(table).getByText('Previous team event')).toBeInTheDocument();
    expect(within(table).getByText('Past')).toBeInTheDocument();
  });
});
