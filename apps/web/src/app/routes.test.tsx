import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { makeUser, renderWithApp, stubApi } from '@/lib/test-utils';

import { AppRoutes } from './routes';

beforeEach(() => {
  stubApi({ '/nav-counts': { team: 3, teamattendance: 0 } });
});
afterEach(() => {
  vi.unstubAllGlobals();
});

const at = () => screen.getByTestId('location').textContent;

describe('route access (SPEC §6.1)', () => {
  it.each([
    ['/workforce'],
    ['/workforce/new'],
    ['/team/rules'],
    ['/team-attendance'],
    ['/team'],
    ['/team/3f1c2d4e-0000-4000-8000-000000000001'], // C1: no request details for employees (app.js:26-27)
    ['/nowhere'],
  ])('sends an employee from %s to the dashboard', async (path) => {
    renderWithApp(<AppRoutes />, { path });
    await waitFor(() => {
      expect(at()).toBe('/dashboard');
    });
  });

  it('lets a lead open Team attendance and Team leave, not office time or rules', async () => {
    const lead = makeUser({ leadsDepartmentId: 'd-design' });
    const { unmount } = renderWithApp(<AppRoutes />, { user: lead, path: '/team' });
    await screen.findByRole('navigation', { name: 'Main' });
    expect(at()).toBe('/team');
    unmount();
    renderWithApp(<AppRoutes />, { user: lead, path: '/team-attendance/office-time' });
    await waitFor(() => {
      expect(at()).toBe('/dashboard');
    });
  });

  it('keeps the owner out of My Leave', async () => {
    renderWithApp(<AppRoutes />, { user: makeUser({ role: 'OWNER' }), path: '/leaves/apply' });
    await waitFor(() => {
      expect(at()).toBe('/dashboard');
    });
  });

  it('lets HR into every management page', async () => {
    renderWithApp(<AppRoutes />, { user: makeUser({ role: 'HR' }), path: '/team/rules' });
    await screen.findByRole('navigation', { name: 'Main' });
    expect(at()).toBe('/team/rules');
  });

  it('sends a signed-out visitor to the login page', async () => {
    renderWithApp(<AppRoutes />, { user: null, path: '/calendar' });
    expect(await screen.findByRole('heading', { name: 'Welcome to Blinto' })).toBeInTheDocument();
    expect(at()).toBe('/login');
  });

  it('puts the password gate in front of the app while a change is required', () => {
    renderWithApp(<AppRoutes />, {
      user: makeUser({ mustChangePassword: true }),
      path: '/dashboard',
    });
    expect(screen.getByRole('heading', { name: 'Change password' })).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Main' })).not.toBeInTheDocument();
  });
});

describe('the shell', () => {
  it('shows nav counts, the account and the page title', async () => {
    renderWithApp(<AppRoutes />, {
      user: makeUser({ role: 'HR', fullName: 'Hr Person' }),
      path: '/team',
    });
    const nav = await screen.findByRole('navigation', { name: 'Main' });
    expect(await within(nav).findByText('3')).toBeInTheDocument();
    expect(within(nav).getByRole('link', { name: /Leave management/ })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(screen.getByRole('button', { name: /Hr Person/ })).toHaveTextContent('Human Resources');
    expect(document.title).toBe('Leave management | Blinto HRMS');
  });

  it('tolerates a missing nav-counts endpoint', async () => {
    stubApi({});
    renderWithApp(<AppRoutes />, { user: makeUser({ role: 'HR' }), path: '/team' });
    const nav = await screen.findByRole('navigation', { name: 'Main' });
    expect(within(nav).queryByText('3')).not.toBeInTheDocument();
  });

  it('opens the account menu and signs out', async () => {
    const signOut = vi.fn(() => Promise.resolve());
    renderWithApp(<AppRoutes />, { path: '/dashboard', auth: { signOut } });
    const user = userEvent.setup();
    const acct = await screen.findByRole('button', { name: /Employee Person/ });
    await user.click(acct);
    expect(acct).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('link', { name: 'Profile settings' })).toBeVisible();
    await user.keyboard('{Escape}');
    expect(acct).toHaveAttribute('aria-expanded', 'false');
    await user.click(acct);
    await user.click(screen.getByRole('link', { name: 'Log out' }));
    expect(signOut).toHaveBeenCalled();
  });

  it('hides the tab bar on the apply screen', async () => {
    const { container } = renderWithApp(<AppRoutes />, { path: '/leaves/apply' });
    await screen.findByRole('navigation', { name: 'Main' });
    expect(container.querySelector('.shell')).toHaveClass('ownact');
    expect(screen.getByRole('link', { name: 'Apply for leave' })).not.toHaveAttribute(
      'aria-current',
    );
  });

  it('links Search and Notifications to their ?d= dialogs on the current page', async () => {
    renderWithApp(<AppRoutes />, { path: '/calendar' });
    expect(await screen.findByRole('link', { name: 'Search' })).toHaveAttribute(
      'href',
      '/calendar?d=find',
    );
    expect(screen.getByRole('link', { name: 'Notifications, 0 unread' })).toHaveAttribute(
      'href',
      '/calendar?d=notes',
    );
  });
});
