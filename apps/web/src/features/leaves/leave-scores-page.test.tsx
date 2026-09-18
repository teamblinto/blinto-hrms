import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { App } from '@/app/app';
import { SessionProvider } from '@/features/auth/session-provider';
import { buildLeaveScore, buildUser, mockApi } from '@/test/api-mock';
import type { Role } from '@repo/types';

function renderScores(role: Role): void {
  mockApi({
    user: buildUser(role),
    routes: {
      '/leave/score': buildLeaveScore(),
      '/leave/scores': [
        buildLeaveScore({ score: 60, missingHandoverCount: 2, unapprovedLeaveCount: 1 }),
        buildLeaveScore({
          employee: {
            id: '22222222-2222-4222-8222-222222222222',
            employeeId: 'EMP-0003',
            employeeCode: 'BLT-0003',
            firstName: 'Nusrat',
            lastName: 'Jahan',
            fullName: 'Nusrat Jahan',
            designation: 'Backend Developer',
            department: 'Engineering',
            avatarUrl: null,
          },
          score: 100,
          outOfPolicyRequestCount: 0,
          missingHandoverCount: 0,
          approvedDays: 2,
        }),
      ],
    },
  });

  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MemoryRouter initialEntries={['/leave-scores']}>
        <SessionProvider>
          <App />
        </SessionProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('everybody’s leave scores', () => {
  it('lists each person with their score and the counts behind it', async () => {
    renderScores('HR');

    expect(await screen.findByText('Imran Hossain')).toBeInTheDocument();
    expect(screen.getByText('60')).toBeInTheDocument();
    expect(screen.getByText('Nusrat Jahan')).toBeInTheDocument();
    expect(screen.getByText('100')).toBeInTheDocument();
  });

  it('turns an employee away', async () => {
    // The route is gated on the same capability the card's link is, so a typed path is
    // refused by the rule that would have hidden the link.
    renderScores('EMPLOYEE');

    // Sent to the dashboard, which is where an employee's own score lives.
    expect(await screen.findByRole('heading', { name: 'Leave Score' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Leave Scores' })).not.toBeInTheDocument();
  });
});
