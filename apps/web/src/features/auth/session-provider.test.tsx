import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { queryKeys } from '@/lib/query-keys';
import { makeUser, stubApi } from '@/lib/test-utils';
import { onUserChange } from '@/lib/user-scope';

import { useAuth } from './session-context';
import { SessionProvider } from './session-provider';

function Who(): React.JSX.Element {
  const { session, signOut } = useAuth();

  return (
    <button type="button" onClick={() => void signOut()}>
      {session?.user.fullName ?? 'signed out'}
    </button>
  );
}

describe('the session provider', () => {
  it('signs out completely: no stale person, no cached data, no per-user state', async () => {
    stubApi({
      '/auth/me': {
        user: makeUser(),
        today: '2026-12-02',
        orgTimezone: 'Asia/Dhaka',
        serverNow: '2026-12-02T04:00:00.000Z',
      },
      '/auth/logout': { ok: true },
    });
    const reset = vi.fn();
    onUserChange(reset);
    const client = new QueryClient();
    render(
      <QueryClientProvider client={client}>
        <SessionProvider>
          <Who />
        </SessionProvider>
      </QueryClientProvider>,
    );
    const button = await screen.findByRole('button', { name: 'Employee Person' });
    client.setQueryData([...queryKeys.leave, 'requests'], ['typed by the first person']);

    await userEvent.setup().click(button);

    expect(await screen.findByRole('button', { name: 'signed out' })).toBeInTheDocument();
    await waitFor(() => {
      expect(reset).toHaveBeenCalledOnce();
    });
    expect(client.getQueryData([...queryKeys.leave, 'requests'])).toBeUndefined();
  });
});
