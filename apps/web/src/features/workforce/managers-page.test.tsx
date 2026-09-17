import type { AuthenticatedUser } from '@repo/types';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { App } from '@/app/app';
import { SessionProvider } from '@/features/auth/session-provider';
import { buildUser, mockApi, requestedUrl } from '@/test/api-mock';

const MANAGER = buildUser('EMPLOYEE', {
  id: '11111111-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  firstName: 'Abu',
  lastName: 'Sayem',
  fullName: 'Abu Sayem',
  email: 'abu@blinto.co',
  designation: 'Engineering Lead',
});

const REPORT = buildUser('EMPLOYEE', {
  id: '22222222-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
  firstName: 'Nusrat',
  lastName: 'Jahan',
  fullName: 'Nusrat Jahan',
  email: 'nusrat@blinto.co',
  designation: 'Backend Developer',
});

function renderManagers(
  user = buildUser('ADMIN'),
  people: AuthenticatedUser[] = [MANAGER, REPORT],
) {
  mockApi({
    user,
    routes: {
      '/users': { items: people, total: people.length, page: 1, pageSize: 20, totalPages: 1 },
      [`/users/${REPORT.id}/manager`]: { ...REPORT, managerUserId: MANAGER.id },
    },
  });

  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MemoryRouter initialEntries={['/managers']}>
        <SessionProvider>
          <App />
        </SessionProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

/** What the page sent when a manager was chosen. */
async function sentManager(): Promise<Record<string, unknown>> {
  return waitFor(() => {
    const call = vi
      .mocked(fetch)
      .mock.calls.find(
        ([url, init]) =>
          requestedUrl(url).endsWith(`/users/${REPORT.id}/manager`) && init?.method === 'PATCH',
      );

    expect(call).toBeDefined();

    const body = call?.[1]?.body;

    return JSON.parse(typeof body === 'string' ? body : '{}') as Record<string, unknown>;
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('the managers page', () => {
  it('gives every employee a row and a dropdown of their own', async () => {
    renderManagers();

    expect(await screen.findByRole('heading', { name: 'Managers' })).toBeInTheDocument();

    // Awaited rather than read straight off: the heading renders before the directory has
    // arrived, so asserting on the rows at that moment tests the loading state instead.
    expect(
      await screen.findByRole('combobox', { name: 'Manager for Nusrat Jahan' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Manager for Abu Sayem' })).toBeInTheDocument();
  });

  it('saves the moment a manager is chosen, with no Save button to press', async () => {
    /*
     * Each row is one independent decision. A page-wide save would invite half of it
     * succeeding with nothing to say which half.
     */
    renderManagers();

    const picker = await screen.findByRole('combobox', { name: 'Manager for Nusrat Jahan' });

    await userEvent.selectOptions(picker, MANAGER.id);

    await expect(sentManager()).resolves.toEqual({ managerUserId: MANAGER.id });
  });

  it('offers the person themselves, labelled for what it does', async () => {
    // Somebody set as their own manager approves their own leave. Offering it plainly beats
    // leaving it as a trick of picking your own name out of a list.
    renderManagers();

    const picker = await screen.findByRole('combobox', { name: 'Manager for Nusrat Jahan' });

    expect(
      within(picker).getByRole('option', { name: 'Nusrat Jahan (their own manager)' }),
    ).toBeInTheDocument();
  });

  it('never offers somebody as their own colleague twice', async () => {
    // Their own name appears once, as the self option -- not again in the list of everybody.
    renderManagers();

    const picker = await screen.findByRole('combobox', { name: 'Manager for Abu Sayem' });

    expect(within(picker).queryAllByRole('option', { name: /^Abu Sayem/ })).toHaveLength(1);
  });

  it('says on the row when somebody approves their own leave', async () => {
    renderManagers(buildUser('ADMIN'), [{ ...REPORT, managerUserId: REPORT.id }]);

    expect(await screen.findByText('Approves their own leave')).toBeInTheDocument();
  });

  it('clears the manager back to HR', async () => {
    renderManagers(buildUser('ADMIN'), [{ ...REPORT, managerUserId: MANAGER.id }, MANAGER]);

    const picker = await screen.findByRole('combobox', { name: 'Manager for Nusrat Jahan' });

    await userEvent.selectOptions(picker, '');

    await expect(sentManager()).resolves.toEqual({ managerUserId: null });
  });
});

describe('who reaches the managers page', () => {
  it('keeps out somebody without the capability', async () => {
    // HR does not hold `user:manage:manager` by default; an administrator can grant it.
    mockApi({ user: buildUser('HR') });

    render(
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <MemoryRouter initialEntries={['/managers']}>
          <SessionProvider>
            <App />
          </SessionProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(await screen.findByRole('heading', { name: /today’s status/i })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Managers' })).not.toBeInTheDocument();
  });

  it('puts the entry in the sidebar for an administrator', async () => {
    renderManagers();

    const sidebar = await screen.findByRole('navigation', { name: /main/i });

    expect(within(sidebar).getByRole('link', { name: /managers/i })).toBeInTheDocument();
  });
});
