import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { SessionProvider } from '@/features/auth/session-provider';
import { buildUser, mockApi } from '@/test/api-mock';

import { App } from './app';

function renderApp(initialEntry = '/'): void {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });

  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[initialEntry]}>
        <SessionProvider>
          <App />
        </SessionProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('App', () => {
  it('sends anonymous visitors to the login screen', async () => {
    mockApi({ user: null });
    renderApp('/dashboard');

    expect(
      await screen.findByRole('heading', { name: /^sign in$/i }),
    ).toBeInTheDocument();
  });

  it('restores an existing session without signing in again', async () => {
    // The session lives in an httpOnly cookie, so a reload is a fresh `/auth/me`.
    mockApi({ user: buildUser('EMPLOYEE') });
    renderApp('/dashboard');

    expect(await screen.findByRole('heading', { name: /today’s status/i })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /leave balances/i })).toBeInTheDocument();
  });

  it('signs in with credentials and lands on the dashboard', async () => {
    const user = userEvent.setup();
    // Signed out to begin with, so `/auth/me` answers 401 and the form is reachable;
    // the login call then establishes the session.
    mockApi({ user: null });
    renderApp('/login');

    await user.type(await screen.findByLabelText(/email/i), 'imran.hossain@blinto.co');
    await user.type(screen.getByLabelText(/password/i), 'Corr3ct-Horse-Battery');
    await user.click(screen.getByRole('button', { name: /^sign in$/i }));

    expect(await screen.findByRole('heading', { name: /today’s status/i })).toBeInTheDocument();
  });

  it('reports a rejected sign-in without leaving the page', async () => {
    const user = userEvent.setup();
    mockApi({ user: null });
    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Promise.resolve(
          new Response(
            JSON.stringify({
              statusCode: 401,
              code: 'INVALID_CREDENTIALS',
              message: 'Invalid email or password.',
            }),
            { status: 401, headers: { 'Content-Type': 'application/json' } },
          ),
        ),
      ),
    );
    renderApp('/login');

    await user.type(await screen.findByLabelText(/email/i), 'wrong@blinto.co');
    await user.type(screen.getByLabelText(/password/i), 'nope');
    await user.click(screen.getByRole('button', { name: /^sign in$/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/invalid email or password/i);
    expect(screen.getByRole('heading', { name: /^sign in$/i })).toBeInTheDocument();
  });

  it('renders the dashboard from the API rather than from fixtures', async () => {
    mockApi({ user: buildUser('EMPLOYEE') });
    renderApp('/dashboard');

    // 13 remaining of 15, which is what the balance endpoint returned.
    expect(await screen.findByText('13')).toBeInTheDocument();
    // 26,580 seconds formatted as the design's "Working Hours" value.
    expect(screen.getByText('7h 23m')).toBeInTheDocument();
    // A colleague from the workforce endpoint, not from the fixture roster.
    expect(screen.getByText('Abu Sayem')).toBeInTheDocument();
  });

  it('hides manager-only navigation from employees', async () => {
    mockApi({ user: buildUser('EMPLOYEE') });
    renderApp('/dashboard');

    const sidebar = await screen.findByRole('navigation', { name: /main/i });

    expect(
      within(sidebar).queryByRole('link', { name: /team operations/i }),
    ).not.toBeInTheDocument();
    // A role-agnostic section is still there, so the assertion above is about permissions
    // rather than about the sidebar being empty.
    expect(within(sidebar).getByRole('link', { name: /leaves/i })).toBeInTheDocument();
  });

  it('shows payroll to nobody while the section is hidden', async () => {
    // Hidden for every role, not gated by one: the screens run on fixtures, so a link to
    // invented salary figures would be worse than a missing menu item.
    mockApi({ user: buildUser('ADMIN') });
    renderApp('/dashboard');

    const sidebar = await screen.findByRole('navigation', { name: /main/i });

    expect(within(sidebar).queryByRole('link', { name: /payroll/i })).not.toBeInTheDocument();
  });

  it('gives HR the workforce and team operations entries', async () => {
    mockApi({ user: buildUser('HR') });
    renderApp('/dashboard');

    const sidebar = await screen.findByRole('navigation', { name: /main/i });

    expect(within(sidebar).getByRole('link', { name: /team operations/i })).toBeInTheDocument();
    expect(within(sidebar).getByRole('link', { name: /workforce/i })).toBeInTheDocument();
  });

  it('redirects employees away from manager-only routes', async () => {
    mockApi({ user: buildUser('EMPLOYEE') });
    renderApp('/workforce');

    expect(await screen.findByRole('heading', { name: /today’s status/i })).toBeInTheDocument();
  });
});
