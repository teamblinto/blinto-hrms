import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { App } from '@/app/app';
import { SessionProvider } from '@/features/auth/session-provider';
import {
  buildAttendanceScore,
  buildLeaveScore,
  buildUser,
  mockApi,
  requestedUrl,
} from '@/test/api-mock';

function renderDashboard(role: 'ADMIN' | 'HR' | 'EMPLOYEE'): ReturnType<typeof userEvent.setup> {
  mockApi({
    user: buildUser(role),
    routes: {
      '/leave/score': buildLeaveScore(),
      '/attendance/scores': [buildAttendanceScore({ month: '2026-09' })],
      '/leave/scores': [buildLeaveScore({ month: '2026-09' })],
    },
  });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });

  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/dashboard']}>
        <SessionProvider>
          <App />
        </SessionProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );

  return userEvent.setup();
}

/** Every request the screen made, by path. */
function requested(path: string): boolean {
  return vi
    .mocked(fetch)
    .mock.calls.some(
      ([url]) => new URL(requestedUrl(url), 'http://localhost').pathname === `/api/v1${path}`,
    );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('the administrator’s dashboard', () => {
  it('leads with Quick Actions, including the two score lists, above Today', async () => {
    renderDashboard('ADMIN');

    const quickActions = await screen.findByRole('region', { name: 'Quick Actions' });
    const teamToday = await screen.findByRole('heading', { name: 'Team Today' });

    expect(within(quickActions).getByRole('button', { name: 'Attendance Scores' })).toBeVisible();
    expect(within(quickActions).getByRole('button', { name: 'Leave Scores' })).toBeVisible();
    // The four everyday shortcuts are still there.
    for (const label of ['Apply Leave', 'Attendance', 'Calendar', 'Workforce']) {
      expect(within(quickActions).getByRole('button', { name: label })).toBeInTheDocument();
    }
    // Above the overview, not below it.
    expect(
      quickActions.compareDocumentPosition(teamToday) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    // Exactly one Quick Actions panel, not the new one plus the old one further down.
    expect(screen.getAllByRole('region', { name: 'Quick Actions' })).toHaveLength(1);
  });

  it('shows no personal score cards, and does not ask for them', async () => {
    renderDashboard('ADMIN');

    await screen.findByRole('region', { name: 'Quick Actions' });
    expect(screen.queryByRole('heading', { name: 'Attendance Score' })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Leave Score' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'See everyone’s scores' })).not.toBeInTheDocument();
    expect(requested('/attendance/score')).toBe(false);
    expect(requested('/leave/score')).toBe(false);
  });

  it('drops Late Today and the last five working days, which the overview already covers', async () => {
    renderDashboard('ADMIN');

    await screen.findByRole('heading', { name: 'Team Today' });
    expect(screen.queryByRole('heading', { name: /Late Today/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Last 5 Working Days' })).not.toBeInTheDocument();
    // The overview's own Late tile is still there, which is what makes the card redundant.
    expect(screen.getByText('Late today')).toBeInTheDocument();
  });

  it('opens the score lists from the tiles', async () => {
    const user = renderDashboard('ADMIN');

    await user.click(await screen.findByRole('button', { name: 'Attendance Scores' }));
    expect(await screen.findByRole('heading', { name: 'Attendance Scores' })).toBeInTheDocument();
  });
});

describe('every other dashboard is unchanged', () => {
  it('keeps HR’s score cards, Late Today and working days, and no score tiles', async () => {
    renderDashboard('HR');

    expect(await screen.findByRole('heading', { name: 'Attendance Score' })).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: 'Leave Score' })).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: 'See everyone’s scores' })).toHaveLength(2);
    expect(screen.getByRole('heading', { name: /Late Today/ })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Last 5 Working Days' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Attendance Scores' })).not.toBeInTheDocument();
  });

  it('keeps an employee’s score cards and working days, with Quick Actions below the scores', async () => {
    renderDashboard('EMPLOYEE');

    const score = await screen.findByRole('heading', { name: 'Attendance Score' });
    const quickActions = screen.getByRole('region', { name: 'Quick Actions' });

    expect(screen.getByRole('heading', { name: 'Last 5 Working Days' })).toBeInTheDocument();
    expect(
      score.compareDocumentPosition(quickActions) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Leave Scores' })).not.toBeInTheDocument();
  });
});
