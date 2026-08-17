import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it } from 'vitest';

import { SessionProvider } from '@/features/auth/session-provider';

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

beforeEach(() => {
  globalThis.localStorage.clear();
});

describe('App', () => {
  it('sends anonymous visitors to the login screen', () => {
    renderApp('/dashboard');

    expect(screen.getByRole('heading', { name: /welcome to blinto/i })).toBeInTheDocument();
  });

  it('signs an employee in and shows their dashboard', async () => {
    const user = userEvent.setup();
    renderApp('/login');

    await user.click(screen.getByRole('button', { name: /login/i }));

    expect(await screen.findByRole('heading', { name: /today’s status/i })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /leave balances/i })).toBeInTheDocument();
  });

  it('hides manager-only navigation from employees', async () => {
    const user = userEvent.setup();
    renderApp('/login');
    await user.click(screen.getByRole('button', { name: /login/i }));

    const sidebar = await screen.findByRole('navigation', { name: /main/i });

    expect(
      within(sidebar).queryByRole('link', { name: /team operations/i }),
    ).not.toBeInTheDocument();
    expect(within(sidebar).getByRole('link', { name: /payroll/i })).toBeInTheDocument();
  });

  it('gives HR the workforce and team operations entries', async () => {
    const user = userEvent.setup();
    renderApp('/login');

    await user.selectOptions(screen.getByLabelText(/sign in as/i), 'hr');
    await user.click(screen.getByRole('button', { name: /login/i }));

    const sidebar = await screen.findByRole('navigation', { name: /main/i });

    expect(within(sidebar).getByRole('link', { name: /team operations/i })).toBeInTheDocument();
    expect(within(sidebar).getByRole('link', { name: /workforce/i })).toBeInTheDocument();
  });

  it('redirects employees away from manager-only routes', async () => {
    const user = userEvent.setup();
    renderApp('/login');
    await user.click(screen.getByRole('button', { name: /login/i }));
    await screen.findByRole('heading', { name: /today’s status/i });

    renderApp('/workforce');

    expect(await screen.findAllByRole('heading', { name: /today’s status/i })).not.toHaveLength(0);
  });
});
