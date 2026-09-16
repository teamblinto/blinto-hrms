import type { TodayOverview } from '@repo/types';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { App } from '@/app/app';
import { SessionProvider } from '@/features/auth/session-provider';
import { formatInstantTime } from '@/lib/format';
import {
  buildTodayMember,
  buildTodayOverview,
  buildUser,
  CLOCKED_IN_AT,
  CLOCKED_OUT_AT,
  mockApi,
  requestedUrl,
} from '@/test/api-mock';

function renderDashboard(user = buildUser('HR'), overview?: Partial<TodayOverview>): void {
  mockApi({
    user,
    routes: overview ? { '/attendance/today': buildTodayOverview(overview) } : {},
  });

  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MemoryRouter initialEntries={['/dashboard']}>
        <SessionProvider>
          <App />
        </SessionProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

/** The Team Today panel, addressed by its own heading rather than by position. */
async function roster(): Promise<HTMLElement> {
  const heading = await screen.findByRole('heading', { name: /team today/i });
  const panel = heading.closest<HTMLElement>('div[class*="rounded"]')?.parentElement;

  expect(panel).not.toBeNull();

  return panel!;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('the four summary cards', () => {
  it('counts present as everybody who clocked in, not just those still here', async () => {
    /*
     * The figure this whole panel exists to correct. Presence counted by open sessions made
     * the office read as empty by evening, because clocking out removed you from it.
     */
    renderDashboard();

    expect(await screen.findByText('3 / 4')).toBeInTheDocument();
    expect(screen.getByText('2 still in · 1 left for the day')).toBeInTheDocument();
  });

  it('says late is a subset of the present rather than a fourth group', async () => {
    // Four figures side by side invite being added up. Without this wording, 3 present + 1
    // away + 1 late + 1 missing reads as six people in a company of five.
    renderDashboard();

    expect(await screen.findByText('of the 3 present')).toBeInTheDocument();
  });

  it('leaves people on leave out of the denominator', async () => {
    // Five people, one away: four are expected to work, not five. Otherwise a fully staffed
    // day reads as understaffed every time somebody takes a holiday.
    renderDashboard();

    const present = await screen.findByText('3 / 4');

    expect(present).toBeInTheDocument();
    expect(screen.queryByText('3 / 5')).not.toBeInTheDocument();
  });

  it('says plainly when nobody is rostered, rather than showing a stark nought', async () => {
    renderDashboard(buildUser('HR'), {
      holidayName: 'Victory Day',
      members: [],
      counts: {
        expected: 0,
        present: 0,
        stillIn: 0,
        left: 0,
        onLeave: 0,
        late: 0,
        notCheckedIn: 0,
      },
    });

    expect(await screen.findByText(/nobody is rostered today — victory day/i)).toBeInTheDocument();
  });
});

describe('opening a figure into the people behind it', () => {
  it('narrows the roster to the group that was pressed', async () => {
    renderDashboard();

    const panel = await roster();

    expect(within(panel).getByText('Rafsan Zahid')).toBeInTheDocument();
    expect(within(panel).getByText('Sadia Karim')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: /on leave/i }));

    await waitFor(() => {
      expect(within(panel).queryByText('Rafsan Zahid')).not.toBeInTheDocument();
    });
    expect(within(panel).getByText('Sadia Karim')).toBeInTheDocument();
  });

  it('shows only the late among the present when Late is pressed', async () => {
    // Late is a property of an arrival, so the filter is the present who were late -- not a
    // state of its own that somebody could be in without having arrived.
    renderDashboard();

    await userEvent.click(await screen.findByRole('button', { name: /late today/i }));

    const panel = await roster();

    await waitFor(() => {
      expect(within(panel).getByText('Tanvir Alam')).toBeInTheDocument();
    });
    expect(within(panel).queryByText('Rafsan Zahid')).not.toBeInTheDocument();
  });

  it('gives the same control back to widen it again', async () => {
    renderDashboard();

    const card = await screen.findByRole('button', { name: /on leave/i });

    await userEvent.click(card);
    expect(card).toHaveAttribute('aria-pressed', 'true');

    await userEvent.click(card);
    expect(card).toHaveAttribute('aria-pressed', 'false');
  });

  it('gives each person the detail their own state actually has', async () => {
    renderDashboard();

    const panel = await roster();

    /*
     * The times are composed with the same formatter the row uses rather than written out.
     *
     * `formatInstantTime` renders in the *viewer's* timezone, so a literal "8:30 am" asserts
     * that the machine running the test sits in Asia/Dhaka -- true on a developer's laptop
     * here and false on CI, where the same instant is 2:30 am. What the row is actually
     * responsible for is the composition: the arrival, then the departure or the lateness,
     * in that order and with those words. That is what this checks.
     */
    const arrived = formatInstantTime(CLOCKED_IN_AT);
    const departed = formatInstantTime(CLOCKED_OUT_AT);

    // Present: when they arrived, and when they left if they have. Away: what leave.
    // Missing: when they were due, which is the only thing there is to say about them.
    expect(within(panel).getByText(`In ${arrived} · out ${departed}`)).toBeInTheDocument();
    expect(within(panel).getByText(`In ${arrived} · 22m late`)).toBeInTheDocument();
    expect(within(panel).getByText('Annual Leave')).toBeInTheDocument();
    expect(within(panel).getByText('Due at 08:30')).toBeInTheDocument();
  });
});

describe('needs attention', () => {
  it('stays off the page entirely when there are no exceptions', async () => {
    renderDashboard();

    expect(await screen.findByRole('heading', { name: /team today/i })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: /needs attention/i })).not.toBeInTheDocument();
  });

  it('names the people who are overdue, and the jobs that are waiting', async () => {
    renderDashboard(buildUser('HR'), {
      attention: {
        missing: [buildTodayMember('Rezaul Haque', 'NOT_CHECKED_IN')],
        reviewCount: 2,
        signupCount: 1,
      },
    });

    const heading = await screen.findByRole('heading', { name: /needs attention/i });
    const panel = heading.closest<HTMLElement>('div[class*="rounded"]')!;

    expect(within(panel).getByText(/1 person is not in yet/i)).toBeInTheDocument();
    expect(within(panel).getByText('Rezaul Haque')).toBeInTheDocument();
    expect(within(panel).getByText('days awaiting review')).toBeInTheDocument();
    expect(within(panel).getByText('signup to approve')).toBeInTheDocument();
  });
});

describe('who the panel is for', () => {
  it('is not fetched at all for somebody who may not read others’ attendance', async () => {
    // Asked before the request rather than after a 403: an employee's dashboard should not
    // be making a call the server is certain to refuse on every load.
    renderDashboard(buildUser('EMPLOYEE'));

    expect(await screen.findByText(/quick actions/i)).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: /team today/i })).not.toBeInTheDocument();

    const asked = vi
      .mocked(fetch)
      .mock.calls.some(([url]) => requestedUrl(url).endsWith('/attendance/today'));

    expect(asked).toBe(false);
  });

  it('leaves the old workforce board to the people without Team Today', async () => {
    // Two lists of the same colleagues on one screen make the reader decide which is
    // authoritative; the one that also says who is missing wins.
    renderDashboard();

    expect(await screen.findByRole('heading', { name: /team today/i })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: /workforce status/i })).not.toBeInTheDocument();
  });
});
