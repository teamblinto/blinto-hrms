import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { App } from '@/app/app';
import { SessionProvider } from '@/features/auth/session-provider';
import { buildAttendanceScore, buildUser, mockApi } from '@/test/api-mock';
import type { SessionUser } from '@repo/types';

function renderDashboard(user: SessionUser, score = buildAttendanceScore()): void {
  mockApi({ user, routes: { '/attendance/score': score } });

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

/** The score card, addressed by its own heading rather than by position. */
async function card(): Promise<HTMLElement> {
  const heading = await screen.findByRole('heading', { name: 'Attendance Score' });

  return heading.closest<HTMLElement>('div[class*="rounded"]')!;
}

/** One deduction line of the card, found by the label it carries. */
function rowFor(panel: HTMLElement, label: string): HTMLElement {
  return within(panel).getByText(label).closest<HTMLElement>('li')!;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('an employee’s own score', () => {
  it('shows the policy’s worked example as 60 out of 100', async () => {
    // Four late against an allowance of two, one unexplained absence:
    // 100 - (2 x 10) - (1 x 20) = 60.
    renderDashboard(buildUser('EMPLOYEE'));

    const panel = await card();

    expect(within(panel).getByText('60')).toBeInTheDocument();
    expect(within(panel).getByText('/ 100')).toBeInTheDocument();
  });

  it('itemises the deductions rather than only the total', async () => {
    /*
     * "60" on its own invites a dispute about the number. Two late past the allowance and one
     * unexplained absence is a statement about days, which an employee can check and answer.
     */
    renderDashboard(buildUser('EMPLOYEE'));

    const panel = await card();

    expect(within(panel).getByText('2 past the 2 allowed')).toBeInTheDocument();

    /*
     * Asserted per row rather than across the card, because the two deductions here happen to
     * be the same figure -- two late past the allowance is 20, and one absence is also 20.
     * A card-wide search for "−20" would pass while both rows showed the same line's penalty.
     */
    expect(within(rowFor(panel, '4 Late arrivals')).getByText('−20')).toBeInTheDocument();
    expect(within(rowFor(panel, '1 Unexplained absence')).getByText('−20')).toBeInTheDocument();
  });

  it('says the month it covers, and that it resets', async () => {
    renderDashboard(buildUser('EMPLOYEE'));

    expect(within(await card()).getByText(/August 2026 · resets each month/)).toBeInTheDocument();
  });

  it('charges nothing for late arrivals inside the allowance', async () => {
    renderDashboard(
      buildUser('EMPLOYEE'),
      buildAttendanceScore({
        score: 100,
        lateCount: 2,
        excessLateCount: 0,
        unauthorizedAbsenceCount: 0,
      }),
    );

    const panel = await card();

    expect(within(panel).getByText('100')).toBeInTheDocument();
    expect(within(panel).getByText('within the 2 allowed')).toBeInTheDocument();
  });

  it('shows a score that has gone below zero rather than hiding it', async () => {
    renderDashboard(
      buildUser('EMPLOYEE'),
      buildAttendanceScore({
        score: -20,
        lateCount: 0,
        excessLateCount: 0,
        unauthorizedAbsenceCount: 6,
      }),
    );

    expect(within(await card()).getByText('-20')).toBeInTheDocument();
  });
});

describe('the day the month was counted from', () => {
  it('is said when it is not the first of the month', async () => {
    // A month that reads 100 despite a fortnight of gaps needs the reader to know why.
    renderDashboard(buildUser('EMPLOYEE'), buildAttendanceScore({ countedFrom: '2026-08-18' }));

    expect(within(await card()).getByText(/Counted from Aug 18/)).toBeInTheDocument();
  });

  it('is left unsaid for a whole month', async () => {
    renderDashboard(buildUser('EMPLOYEE'), buildAttendanceScore({ countedFrom: '2026-08-01' }));

    expect(within(await card()).queryByText(/Counted from/)).not.toBeInTheDocument();
  });

  it('says a month before the score began was not counted at all', async () => {
    renderDashboard(
      buildUser('EMPLOYEE'),
      buildAttendanceScore({ month: '2026-07', countedFrom: '2026-09-18' }),
    );

    expect(
      within(await card()).getByText('Before the score began · not counted'),
    ).toBeInTheDocument();
  });
});

describe('who can open everybody’s', () => {
  it('offers HR the organisation-wide list', async () => {
    renderDashboard(buildUser('HR'));

    expect(
      within(await card()).getByRole('link', { name: /see everyone’s scores/i }),
    ).toBeInTheDocument();
  });

  it('does not offer it to an employee, who may not read it', async () => {
    // The route and the server both refuse them; the card simply does not dangle the link.
    renderDashboard(buildUser('EMPLOYEE'));

    const panel = await card();

    await waitFor(() => {
      expect(within(panel).queryByRole('link', { name: /see everyone/i })).not.toBeInTheDocument();
    });
  });
});
