import type { UserPermissions } from '@repo/types';
import { ROLE_DEFAULT_PERMISSIONS } from '@repo/types';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { App } from '@/app/app';
import { SessionProvider } from '@/features/auth/session-provider';
import { buildUser, mockApi, requestedUrl } from '@/test/api-mock';

const ADMIN = buildUser('ADMIN');
const TARGET_ID = '55555555-5555-4555-8555-555555555555';
const TARGET = buildUser('EMPLOYEE', {
  id: TARGET_ID,
  firstName: 'Abu',
  lastName: 'Sayem',
  fullName: 'Abu Sayem',
});

function onDefaults(role: UserPermissions['role']): UserPermissions {
  return { userId: TARGET_ID, role, effective: [...ROLE_DEFAULT_PERMISSIONS[role]], overrides: [] };
}

function renderEditor(target: UserPermissions, user = ADMIN): void {
  mockApi({
    user,
    routes: {
      [`/users/${TARGET_ID}`]: { ...TARGET, role: target.role },
      [`/users/${TARGET_ID}/permissions`]: target,
    },
  });

  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MemoryRouter initialEntries={[`/permissions/${TARGET_ID}`]}>
        <SessionProvider>
          <App />
        </SessionProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

/** The save the editor sent, once it has been sent. */
async function savedBody(): Promise<unknown> {
  return waitFor(() => {
    const call = vi
      .mocked(fetch)
      .mock.calls.find(
        ([url, init]) =>
          requestedUrl(url).endsWith(`/users/${TARGET_ID}/permissions`) && init?.method === 'PUT',
      );

    expect(call).toBeDefined();

    const body = call?.[1]?.body;

    return typeof body === 'string' ? (JSON.parse(body) as unknown) : null;
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('the permission editor', () => {
  it('draws one switch per module capability, reading the person’s effective list', async () => {
    renderEditor({
      ...onDefaults('EMPLOYEE'),
      effective: [...ROLE_DEFAULT_PERMISSIONS.EMPLOYEE, 'leave:approve'],
      overrides: [{ permission: 'leave:approve', granted: true }],
    });

    await screen.findByRole('heading', { name: 'Abu Sayem' });

    // Granted on top of an employee's defaults: on, and labelled as a decision.
    const approve = screen.getByRole('switch', { name: /approve and reject requests/i });
    expect(approve).toBeChecked();
    expect(screen.getByText('Granted')).toBeInTheDocument();
    // Untouched: off, with nothing to say.
    expect(screen.getByRole('switch', { name: /publish announcements/i })).not.toBeChecked();
    expect(screen.getByText(/1 exception to them/i)).toBeInTheDocument();
  });

  it('sends one change per capability, and forgets an override put back to the default', async () => {
    const user = userEvent.setup();
    renderEditor({
      ...onDefaults('HR'),
      effective: ROLE_DEFAULT_PERMISSIONS.HR.filter((permission) => permission !== 'leave:approve'),
      overrides: [{ permission: 'leave:approve', granted: false }],
    });

    await screen.findByRole('heading', { name: 'Abu Sayem' });

    // Two switches: one back to HR's default, one granted beyond it.
    await user.click(screen.getByRole('switch', { name: /approve and reject requests/i }));
    await user.click(screen.getByRole('switch', { name: /override entitlements/i }));

    const bar = screen.getByRole('region', { name: /unsaved permission changes/i });
    expect(within(bar).getByText(/2 switches changed/i)).toBeInTheDocument();

    await user.click(within(bar).getByRole('button', { name: /save changes/i }));

    expect(await savedBody()).toEqual({
      changes: [
        // HR has this by default, so switching it back on removes the override.
        { permission: 'leave:approve', granted: null },
        // Neither half is HR's, so both are grants.
        { permission: 'leave:set:allocation', granted: true },
        { permission: 'leave:set:opening-balance', granted: true },
      ],
    });
  });

  it('locks an administrator’s switches on', async () => {
    renderEditor(onDefaults('ADMIN'));

    await screen.findByRole('heading', { name: 'Abu Sayem' });

    for (const control of screen.getAllByRole('switch')) {
      expect(control).toBeChecked();
      expect(control).toBeDisabled();
    }
    expect(screen.getByText(/holds every permission/i)).toBeInTheDocument();
  });

  it('turns HR away from the editor altogether', async () => {
    renderEditor(onDefaults('EMPLOYEE'), buildUser('HR'));

    // Bounced to the dashboard: the route requires `permission:manage`.
    expect(await screen.findByRole('heading', { name: /today’s status/i })).toBeInTheDocument();
    expect(screen.queryByRole('switch')).not.toBeInTheDocument();
  });
});
