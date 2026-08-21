import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import type { NotificationCounts } from '@repo/types';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { queryKeys } from '@/data/queries';

import { useClearSection } from './use-clear-section';

/** Mutable so a test can change the counts mid-flight, the way a live notification does. */
let leaveUnread = 0;
let markReadCalls: string[] = [];

function stubFetch(): void {
  vi.stubGlobal(
    'fetch',
    vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;

      if (url.includes('/notifications/read')) {
        const body = typeof init?.body === 'string' ? init.body : '{}';
        const parsed = JSON.parse(body) as { category?: string };

        if (parsed.category) markReadCalls.push(parsed.category);

        return Promise.resolve(new Response('{}', { status: 200 }));
      }

      if (url.includes('/notifications/counts')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              unseen: leaveUnread,
              unread: leaveUnread,
              byCategory: {
                ATTENDANCE: 0,
                LEAVE: leaveUnread,
                ANNOUNCEMENT: 0,
                CALENDAR: 0,
                WORKFORCE: 0,
                SYSTEM: 0,
              },
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          ),
        );
      }

      return Promise.resolve(new Response('{}', { status: 404 }));
    }),
  );
}

function harness(): {
  client: QueryClient;
  wrapper: (props: { children: ReactNode }) => ReactNode;
} {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });

  return {
    client,
    wrapper: ({ children }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    ),
  };
}

beforeEach(() => {
  leaveUnread = 0;
  markReadCalls = [];
  stubFetch();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('useClearSection', () => {
  it('clears the backlog that was waiting when the page opened', async () => {
    leaveUnread = 3;
    const { wrapper } = harness();

    renderHook(() => useClearSection('LEAVE'), { wrapper });

    await waitFor(() => {
      expect(markReadCalls).toEqual(['LEAVE']);
    });
  });

  it('leaves a notification that arrives while the page is open, so the bell can announce it', async () => {
    // The bug this exists for: HR sitting on Team Operations when somebody applies for leave.
    // The count went from zero to one, the old hook read that as "there is a backlog", and
    // marked it read on arrival -- and because marking read also marks seen, the bell badge
    // never appeared. The notification was retired before anyone could be told about it.
    const { client, wrapper } = harness();

    renderHook(() => useClearSection('LEAVE'), { wrapper });

    // Nothing to clear on arrival at the page.
    await waitFor(() => {
      expect(client.getQueryState([...queryKeys.notifications, 'counts'])?.status).toBe('success');
    });
    expect(markReadCalls).toEqual([]);

    // Now a notification lands and the stream refetches the counts.
    leaveUnread = 1;
    await client.invalidateQueries({ queryKey: queryKeys.notifications });

    await waitFor(() => {
      const counts = client.getQueryData<NotificationCounts>([
        ...queryKeys.notifications,
        'counts',
      ]);

      expect(counts?.byCategory.LEAVE).toBe(1);
    });

    // The whole point: it is still unread, so the badge shows it.
    expect(markReadCalls).toEqual([]);
  });

  it('asks once per visit even though clearing refetches the counts', async () => {
    leaveUnread = 2;
    const { wrapper } = harness();

    renderHook(() => useClearSection('LEAVE'), { wrapper });

    await waitFor(() => {
      expect(markReadCalls).toEqual(['LEAVE']);
    });

    // The mock still reports two unread, which is the state that would make an unguarded
    // hook clear again on every refetch.
    await new Promise((resolve) => setTimeout(resolve, 120));
    expect(markReadCalls).toEqual(['LEAVE']);
  });

  it('clears again on a fresh visit, because remounting is what a new visit is', async () => {
    leaveUnread = 1;
    const { wrapper } = harness();

    const first = renderHook(() => useClearSection('LEAVE'), { wrapper });
    await waitFor(() => {
      expect(markReadCalls).toEqual(['LEAVE']);
    });
    first.unmount();

    leaveUnread = 4;
    renderHook(() => useClearSection('LEAVE'), { wrapper });

    await waitFor(() => {
      expect(markReadCalls).toEqual(['LEAVE', 'LEAVE']);
    });
  });
});
