import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { App } from '@/app/app';
import { SessionProvider } from '@/features/auth/session-provider';
import { buildUser, failsWith, mockApi, requestedUrl } from '@/test/api-mock';

const TARGET_ID = '99999999-9999-4999-8999-999999999999';

/** A former employee: removed, and so eligible for deletion. */
const REMOVED = buildUser('EMPLOYEE', {
  id: TARGET_ID,
  employeeId: 'EMP-0042',
  firstName: 'Mukta',
  lastName: 'Rahman',
  fullName: 'Mukta Rahman',
  email: 'mukta.rahman@blinto.co',
  deletedAt: '2026-09-01T00:00:00.000Z',
});

const PURGED = {
  id: TARGET_ID,
  fullName: 'Mukta Rahman',
  reassigned: { announcements: 0, events: 0, polls: 0 },
};

function renderAt(
  path: string,
  role: 'ADMIN' | 'HR',
  { purge, target }: { purge?: unknown; target?: unknown } = {},
): void {
  mockApi({
    user: buildUser(role),
    routes: {
      [`/users/${TARGET_ID}`]: target ?? REMOVED,
      [`/users/${TARGET_ID}/purge`]: purge ?? PURGED,
      [`/users/${TARGET_ID}/restore`]: { ...REMOVED, deletedAt: null },
      [`/leave/balances/${TARGET_ID}`]: [],
      [`/attendance/users/${TARGET_ID}`]: [],
      '/leave/requests': { items: [], total: 0, page: 1, pageSize: 10, totalPages: 1 },
      '/users': { items: [REMOVED], total: 1, page: 1, pageSize: 10, totalPages: 1 },
    },
  });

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

/** The body of the deletion request, once it has been sent. */
async function purgeBody(): Promise<unknown> {
  return waitFor(() => {
    const call = vi.mocked(fetch).mock.calls.find(([url]) => requestedUrl(url).endsWith('/purge'));

    expect(call).toBeDefined();

    const body = call?.[1]?.body;

    return typeof body === 'string' ? (JSON.parse(body) as unknown) : body;
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("a removed employee's page", () => {
  it('offers an administrator both restore and delete permanently', async () => {
    renderAt(`/workforce/${TARGET_ID}`, 'ADMIN');

    expect(await screen.findByRole('button', { name: 'Restore employee' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Delete permanently' })).toBeInTheDocument();
  });

  it('deletes only once the name is typed, then returns to the removed list', async () => {
    const user = userEvent.setup();
    renderAt(`/workforce/${TARGET_ID}`, 'ADMIN');

    await user.click(await screen.findByRole('button', { name: 'Delete permanently' }));

    const dialog = await screen.findByRole('dialog', {
      name: 'Delete Mukta Rahman permanently?',
    });
    const confirm = within(dialog).getByRole('button', { name: 'Delete permanently' });

    expect(confirm).toBeDisabled();

    await user.type(within(dialog).getByLabelText(/to confirm/), 'mukta');
    expect(confirm).toBeDisabled();

    // Case and spacing do not matter; the letters do.
    await user.type(within(dialog).getByLabelText(/to confirm/), '  RAHMAN');
    expect(confirm).toBeEnabled();

    await user.click(confirm);

    expect(await purgeBody()).toEqual({ confirmName: 'mukta  RAHMAN' });
    expect(
      await screen.findByRole('button', { name: 'Back to the directory' }),
    ).toBeInTheDocument();
  });

  it('says why when the server refuses, and stays open', async () => {
    const user = userEvent.setup();
    renderAt(`/workforce/${TARGET_ID}`, 'ADMIN', { purge: failsWith(409, 'USER_NOT_REMOVED') });

    await user.click(await screen.findByRole('button', { name: 'Delete permanently' }));

    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText(/to confirm/), 'Mukta Rahman');
    await user.click(within(dialog).getByRole('button', { name: 'Delete permanently' }));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(/Mocked failure/);
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('offers HR restore, and never delete permanently', async () => {
    renderAt(`/workforce/${TARGET_ID}`, 'HR');

    expect(await screen.findByRole('button', { name: 'Restore employee' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Delete permanently' })).not.toBeInTheDocument();
  });

  it('never offers delete permanently for somebody still employed', async () => {
    renderAt(`/workforce/${TARGET_ID}`, 'ADMIN', { target: { ...REMOVED, deletedAt: null } });

    expect(await screen.findByRole('button', { name: 'Remove employee' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Delete permanently' })).not.toBeInTheDocument();
  });
});

describe('the removed employees list', () => {
  it('gives an administrator restore and delete permanently on each row', async () => {
    const user = userEvent.setup();
    renderAt('/workforce?view=removed', 'ADMIN');

    expect(await screen.findByRole('button', { name: 'Restore Mukta Rahman' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Delete Mukta Rahman permanently' }));

    expect(
      await screen.findByRole('dialog', { name: 'Delete Mukta Rahman permanently?' }),
    ).toBeInTheDocument();
  });

  it('restores from the row', async () => {
    const user = userEvent.setup();
    renderAt('/workforce?view=removed', 'ADMIN');

    await user.click(await screen.findByRole('button', { name: 'Restore Mukta Rahman' }));

    await waitFor(() => {
      expect(
        vi.mocked(fetch).mock.calls.some(([url]) => requestedUrl(url).endsWith('/restore')),
      ).toBe(true);
    });
  });

  it('gives HR restore only', async () => {
    renderAt('/workforce?view=removed', 'HR');

    expect(await screen.findByRole('button', { name: 'Restore Mukta Rahman' })).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Delete Mukta Rahman permanently' }),
    ).not.toBeInTheDocument();
  });
});
