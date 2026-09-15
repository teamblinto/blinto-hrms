import type { PersonSummary, Team } from '@repo/types';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { App } from '@/app/app';
import { SessionProvider } from '@/features/auth/session-provider';
import { buildUser, mockApi, requestedUrl } from '@/test/api-mock';

function person(id: string, fullName: string): PersonSummary {
  const [firstName = '', lastName = ''] = fullName.split(' ');

  return {
    id,
    employeeId: null,
    employeeCode: null,
    firstName,
    lastName,
    fullName,
    designation: 'Engineer',
    department: 'Engineering',
    avatarUrl: null,
  };
}

const LEAD = person('55555555-5555-4555-8555-555555555555', 'Abu Sayem');
const MEMBER = person('66666666-6666-4666-8666-666666666666', 'Mukta Rahman');

const ENGINEERING: Team = {
  id: '77777777-7777-4777-8777-777777777777',
  name: 'Platform',
  description: 'Runs the services.',
  plannedSize: 4,
  isActive: true,
  lead: LEAD,
  members: [LEAD, MEMBER],
  memberCount: 2,
};

function renderTeams(user = buildUser('ADMIN'), teams: Team[] = [ENGINEERING]): void {
  mockApi({ user, routes: { '/teams': teams, '/teams/unassigned': [] } });

  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MemoryRouter initialEntries={['/teams']}>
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

describe('the teams page', () => {
  it('names the lead as the person who approves that team’s leave', async () => {
    renderTeams();

    expect(await screen.findByRole('heading', { name: 'Platform' })).toBeInTheDocument();
    expect(screen.getByText('Abu Sayem')).toBeInTheDocument();
    expect(screen.getByText(/approves this team’s leave/i)).toBeInTheDocument();
    expect(screen.getByText('2 / 4')).toBeInTheDocument();
  });

  it('says plainly that a team with no lead falls back to HR', async () => {
    // The fallback is the rule working, not a gap, so it is stated rather than left blank.
    renderTeams(buildUser('ADMIN'), [
      { ...ENGINEERING, lead: null, members: [MEMBER], memberCount: 1 },
    ]);

    expect(await screen.findByText(/this team’s leave goes to HR/i)).toBeInTheDocument();
  });

  it('shows an employee the chart but none of the buttons', async () => {
    // "Who decides my leave" is everybody's question; changing the answer is not everybody's
    // to make. The server refuses the writes either way -- this is about not offering them.
    renderTeams(buildUser('EMPLOYEE'));

    expect(await screen.findByRole('heading', { name: 'Platform' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /new team/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /manage/i })).not.toBeInTheDocument();
  });

  it('saves the membership and the lead in one request', async () => {
    /*
     * One save rather than three. A team is one thing on the screen, and separate requests
     * could half-succeed -- renamed but not reassigned -- with nothing to say which half took.
     */
    renderTeams();

    await userEvent.click(await screen.findByRole('button', { name: /manage/i }));
    await userEvent.click(await screen.findByRole('button', { name: /save changes/i }));

    const body = await waitFor(() => {
      const call = vi
        .mocked(fetch)
        .mock.calls.find(
          ([url, init]) =>
            requestedUrl(url).endsWith(`/teams/${ENGINEERING.id}`) && init?.method === 'PATCH',
        );

      expect(call).toBeDefined();

      const sent = call?.[1]?.body;

      expect(typeof sent).toBe('string');

      return JSON.parse(typeof sent === 'string' ? sent : '{}') as Record<string, unknown>;
    });

    expect(body.name).toBe('Platform');
    expect(body.memberIds).toEqual([LEAD.id, MEMBER.id]);
    expect(body.leadUserId).toBe(LEAD.id);
  });

  it('drops the appointment when the lead is taken out of the team', async () => {
    // Otherwise the form would offer a save the server refuses: a lead has to be one of the
    // team's own members.
    renderTeams();

    await userEvent.click(await screen.findByRole('button', { name: /manage/i }));

    const lead = await screen.findByRole('combobox', { name: /team lead/i });

    expect(lead).toHaveValue(LEAD.id);

    await userEvent.click(screen.getByRole('checkbox', { name: /abu sayem/i }));

    expect(lead).toHaveValue('');
  });
});

describe('who reaches Team Operations', () => {
  it('lets a team lead in, on the capability leading a team confers', async () => {
    /*
     * A lead is an ordinary employee with one extra capability, derived on the server from
     * the chart rather than granted by an administrator. The sidebar and the route both ask
     * for the narrow capability, which `leave:approve` implies -- so HR keeps its own way in.
     */
    const lead = buildUser('EMPLOYEE', {
      permissions: [...buildUser('EMPLOYEE').permissions, 'leave:approve:team'],
    });

    mockApi({ user: lead, routes: { '/teams': [ENGINEERING] } });

    render(
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <MemoryRouter initialEntries={['/team-operations']}>
          <SessionProvider>
            <App />
          </SessionProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(
      await screen.findByRole('link', { current: 'page', name: /team operations/i }),
    ).toBeInTheDocument();
  });

  it('keeps an ordinary employee out of it', async () => {
    mockApi({ user: buildUser('EMPLOYEE') });

    render(
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <MemoryRouter initialEntries={['/team-operations']}>
          <SessionProvider>
            <App />
          </SessionProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(screen.queryByRole('link', { name: /team operations/i })).not.toBeInTheDocument();
    });
  });
});
