import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { App } from '@/app/app';
import { SessionProvider } from '@/features/auth/session-provider';
import { buildAttendanceScore, buildLeaveScore, buildUser, mockApi } from '@/test/api-mock';
import type { SessionUser } from '@repo/types';

function renderDashboard(user: SessionUser, score = buildLeaveScore()): void {
  mockApi({
    user,
    routes: { '/attendance/score': buildAttendanceScore(), '/leave/score': score },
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

async function card(): Promise<HTMLElement> {
  const heading = await screen.findByRole('heading', { name: 'Leave Score' });

  return heading.closest<HTMLElement>('div[class*="rounded"]')!;
}

function rowFor(panel: HTMLElement, label: string): HTMLElement {
  return within(panel).getByText(label).closest<HTMLElement>('li')!;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('an employee’s own leave score', () => {
  it('shows the policy’s worked example as 80 out of 100', async () => {
    // Three approved days, one late request, one missing handover: 100 - 10 - 10 = 80.
    renderDashboard(buildUser('EMPLOYEE'));

    const panel = await card();

    expect(within(panel).getByText('80')).toBeInTheDocument();
    expect(within(panel).getByText('/ 100')).toBeInTheDocument();
  });

  it('says in as many words that approved leave costs nothing', async () => {
    /*
     * The question the card otherwise raises -- "does taking my leave lower my score?" --
     * answered with a visible no. The line is there, the count is there, and the deduction
     * column shows a dash rather than a zero.
     */
    renderDashboard(buildUser('EMPLOYEE'));

    const panel = await card();
    const approved = rowFor(panel, '3 Days of approved leave');

    expect(within(approved).getByText('taking leave costs nothing')).toBeInTheDocument();
    expect(within(approved).getByText('—')).toBeInTheDocument();
  });

  it('itemises the deductions rather than only the total', async () => {
    renderDashboard(buildUser('EMPLOYEE'));

    const panel = await card();

    // Both cost ten, so each is asserted on its own row rather than card-wide.
    expect(within(rowFor(panel, '1 Late request')).getByText('−10')).toBeInTheDocument();
    expect(within(rowFor(panel, '1 Missing handover')).getByText('−10')).toBeInTheDocument();
    expect(within(rowFor(panel, '0 Unapproved leaves')).getByText('—')).toBeInTheDocument();
  });

  it('sits beside the attendance score, on one row', async () => {
    // Two halves of one question about the month, and a reader comparing them should not
    // have to scroll between the answers.
    renderDashboard(buildUser('EMPLOYEE'));

    const leave = await card();
    const attendance = (await screen.findByRole('heading', { name: 'Attendance Score' })).closest(
      'div[class*="rounded"]',
    );

    expect(leave.parentElement).toBe(attendance?.parentElement);
    expect(leave.parentElement?.className).toMatch(/grid-cols-2/);
  });

  it('offers nobody else’s scores to an employee', async () => {
    renderDashboard(buildUser('EMPLOYEE'));

    expect(
      within(await card()).queryByRole('link', { name: 'See everyone’s scores' }),
    ).not.toBeInTheDocument();
  });
});

describe('HR’s view', () => {
  it('links to everybody’s leave scores', async () => {
    renderDashboard(buildUser('HR'));

    expect(
      within(await card()).getByRole('link', { name: 'See everyone’s scores' }),
    ).toHaveAttribute('href', '/leave-scores');
  });
});
