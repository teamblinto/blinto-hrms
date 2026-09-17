import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { App } from '@/app/app';
import { SessionProvider } from '@/features/auth/session-provider';
import { buildAttendanceScore, buildUser, mockApi, requestedUrl } from '@/test/api-mock';

const COLLEAGUE = buildUser('EMPLOYEE', {
  id: '77777777-7777-4777-8777-777777777777',
  firstName: 'Mukta',
  lastName: 'Rahman',
  fullName: 'Mukta Rahman',
  email: 'mukta@blinto.co',
});

function renderAttendance(user = buildUser('HR'), path = '/attendance'): void {
  mockApi({
    user,
    routes: {
      '/users': { items: [COLLEAGUE], total: 1, page: 1, pageSize: 100, totalPages: 1 },
      '/attendance/score': buildAttendanceScore({ score: 60, month: '2026-08' }),
      [`/attendance/users/${COLLEAGUE.id}`]: [],
      [`/attendance/users/${user.id}`]: [],
    },
  });

  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MemoryRouter initialEntries={[path]}>
        <SessionProvider>
          <App />
        </SessionProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

async function scoreCard(): Promise<HTMLElement> {
  const heading = await screen.findByRole('heading', { name: 'Attendance Score' });

  return heading.closest<HTMLElement>('div[class*="rounded"]')!;
}

/** The score request the page made, once it has made one. */
async function scoreRequest(): Promise<URL> {
  return waitFor(() => {
    const call = vi
      .mocked(fetch)
      .mock.calls.find(([url]) => requestedUrl(url).includes('/attendance/score'));

    expect(call).toBeDefined();

    return new URL(requestedUrl(call?.[0] ?? ''), 'http://localhost');
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('the score on the attendance screen', () => {
  it('shows the score above the days it is counted from', async () => {
    /*
     * The figure and the days behind it belong on one screen. Checking a score elsewhere and
     * the days here means going to find one from the other, which is how a disputed number
     * turns into a hunt.
     */
    renderAttendance();

    expect(within(await scoreCard()).getByText('60')).toBeInTheDocument();
  });

  it('asks for the colleague being viewed, not the person viewing', async () => {
    renderAttendance(buildUser('HR'), `/attendance?employee=${COLLEAGUE.id}`);

    const asked = await scoreRequest();

    expect(asked.searchParams.get('employee')).toBe(COLLEAGUE.id);
  });

  it('asks for nobody in particular when somebody is reading their own', async () => {
    // Their own score needs no extra capability, and naming themselves would make the server
    // check one they already hold.
    renderAttendance(buildUser('EMPLOYEE'));

    const asked = await scoreRequest();

    expect(asked.searchParams.get('employee')).toBeNull();
  });

  it('anchors the month to the window on screen, not to today', async () => {
    // Reading August's history and being shown September's score is two answers to different
    // questions sitting on one page.
    renderAttendance(buildUser('HR'), '/attendance?range=custom&from=2026-08-01&to=2026-08-31');

    const asked = await scoreRequest();

    expect(asked.searchParams.get('month')).toBe('2026-08');
  });
});
