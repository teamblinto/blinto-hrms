import type { Poll } from '@repo/types';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { App } from '@/app/app';
import { SessionProvider } from '@/features/auth/session-provider';
import { buildUser, mockApi } from '@/test/api-mock';

const NADIA = {
  id: '88888888-8888-4888-8888-888888888888',
  employeeId: 'EMP-0005',
  employeeCode: 'BLT-0005',
  firstName: 'Nadia',
  lastName: 'Karim',
  fullName: 'Nadia Karim',
  designation: 'HR Manager',
  department: 'People',
  avatarUrl: null,
};

const POLL_ID = '99999999-9999-4999-8999-999999999999';
const FRIDAY_12 = 'aaaa1111-1111-4111-8111-111111111111';
const FRIDAY_19 = 'bbbb2222-2222-4222-8222-222222222222';

/**
 * Three votes split two-to-one, so the percentages are the interesting kind: 67 and 33 only
 * add up because the server hands out the leftover point deliberately.
 */
function buildPoll(overrides: Partial<Poll> = {}): Poll {
  return {
    id: POLL_ID,
    question: 'Which Friday suits the team lunch?',
    description: 'The room is booked either way.',
    status: 'OPEN',
    options: [
      { id: FRIDAY_12, label: 'The 12th', votes: 2, share: 67, displayOrder: 1 },
      { id: FRIDAY_19, label: 'The 19th', votes: 1, share: 33, displayOrder: 2 },
    ],
    totalVotes: 3,
    myOptionId: null,
    closesAt: null,
    closedAt: null,
    canVote: true,
    editable: false,
    createdBy: NADIA,
    createdAt: '2026-09-01T04:00:00.000Z',
    updatedAt: '2026-09-01T04:00:00.000Z',
    ...overrides,
  };
}

function renderPolls(role: 'ADMIN' | 'HR' | 'EMPLOYEE', poll: Poll = buildPoll()): void {
  mockApi({
    user: buildUser(role),
    routes: {
      '/polls': { items: [poll], total: 1, page: 1, pageSize: 10, totalPages: 1 },
      [`/polls/${poll.id}/vote`]: { ...poll, myOptionId: FRIDAY_19 },
    },
  });

  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });

  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/polls']}>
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

describe('the poll board', () => {
  it('shows each answer with its percentage and its vote count', async () => {
    /*
     * Both figures, not just the percentage. "67%" of three votes is a fact that reads very
     * differently once the reader can see it was two people, and the percentage on its own is
     * what makes a tiny sample sound like a mandate.
     */
    const poll = await screenPoll('EMPLOYEE');

    expect(within(poll).getByText('The 12th')).toBeInTheDocument();
    expect(within(poll).getByText('67%')).toBeInTheDocument();
    expect(within(poll).getByText('(2)')).toBeInTheDocument();
    expect(within(poll).getByText('33%')).toBeInTheDocument();
    expect(within(poll).getByText('3 votes')).toBeInTheDocument();
  });

  it('names who asked the question', async () => {
    // A poll with no visible author invites people to guess, and the same question reads
    // differently depending on whether it came from HR or from a colleague.
    const poll = await screenPoll('EMPLOYEE');

    expect(within(poll).getByText(/Asked by/)).toBeInTheDocument();
    expect(within(poll).getByText('Nadia Karim')).toBeInTheDocument();
  });

  it('lets an employee answer, and offers no controls for running the poll', async () => {
    const poll = await screenPoll('EMPLOYEE');

    // Nothing to submit until something is chosen: a permanently enabled Vote button beside
    // an unanswered poll is a click that does nothing.
    expect(within(poll).queryByRole('button', { name: 'Vote' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'New Poll' })).not.toBeInTheDocument();
    expect(within(poll).queryByRole('button', { name: /Close voting/ })).not.toBeInTheDocument();

    await userEvent.click(within(poll).getByRole('radio', { name: /The 19th/ }));
    await userEvent.click(within(poll).getByRole('button', { name: 'Vote' }));

    // Asserted against the request that was actually sent, because the endpoint and the
    // chosen option are the two things a broken vote button would get wrong silently.
    const voteCall = vi
      .mocked(fetch)
      .mock.calls.find(([url]) => requestedUrl(url).endsWith(`/polls/${POLL_ID}/vote`));

    expect(voteCall).toBeDefined();
    expect(voteCall?.[1]).toMatchObject({
      method: 'POST',
      body: JSON.stringify({ optionId: FRIDAY_19 }),
    });
  });

  it('offers to change a vote already cast, rather than to cast it again', async () => {
    // The answer on the record is shown as theirs, and the button says what pressing it
    // would actually do.
    const poll = await screenPoll('EMPLOYEE', buildPoll({ myOptionId: FRIDAY_12 }));

    expect(within(poll).getByText('Your answer')).toBeInTheDocument();
    expect(within(poll).getByRole('radio', { name: /The 12th/ })).toBeChecked();

    await userEvent.click(within(poll).getByRole('radio', { name: /The 19th/ }));

    expect(within(poll).getByRole('button', { name: 'Change vote' })).toBeInTheDocument();
  });

  it('accepts no votes once the poll is closed', async () => {
    /*
     * The result stays readable -- that is the point of a closed poll -- but the radios are
     * disabled, so the page cannot invite an answer the server would refuse.
     */
    const poll = await screenPoll(
      'EMPLOYEE',
      buildPoll({ status: 'CLOSED', canVote: false, closedAt: '2026-09-02T04:00:00.000Z' }),
    );

    expect(within(poll).getByText(/voting closed/)).toBeInTheDocument();
    expect(within(poll).getByRole('radio', { name: /The 12th/ })).toBeDisabled();
    expect(within(poll).getByText('67%')).toBeInTheDocument();
  });
});

describe('running a poll', () => {
  it('gives HR the controls an employee does not get', async () => {
    const poll = await screenPoll('HR');

    expect(screen.getByRole('button', { name: 'New Poll' })).toBeInTheDocument();
    expect(within(poll).getByRole('button', { name: /Close voting/ })).toBeInTheDocument();
    expect(within(poll).getByRole('button', { name: /Withdraw Which Friday/ })).toBeInTheDocument();
  });

  it('withholds editing once somebody has answered', async () => {
    /*
     * Rewording an answer somebody already chose changes what their vote meant, and nothing
     * in the result would show that it had happened -- so the server refuses it and the
     * button is not there to promise otherwise.
     */
    const poll = await screenPoll('HR');

    expect(
      within(poll).queryByRole('button', { name: /Edit Which Friday/ }),
    ).not.toBeInTheDocument();
  });

  it('offers editing while the poll is untouched', async () => {
    const poll = await screenPoll(
      'HR',
      buildPoll({
        editable: true,
        totalVotes: 0,
        options: [
          { id: FRIDAY_12, label: 'The 12th', votes: 0, share: 0, displayOrder: 1 },
          { id: FRIDAY_19, label: 'The 19th', votes: 0, share: 0, displayOrder: 2 },
        ],
      }),
    );

    expect(within(poll).getByRole('button', { name: /Edit Which Friday/ })).toBeInTheDocument();
  });
});

/**
 * What was actually passed to `fetch`, as a string.
 *
 * The client builds a `URL` rather than a string, so a plain `typeof url === 'string'` check
 * silently matches nothing -- which is a test that passes by never looking.
 */
function requestedUrl(input: RequestInfo | URL): string {
  if (typeof input === 'string') {
    return input;
  }

  return input instanceof URL ? input.href : input.url;
}

/** Renders the board and hands back the card, which is what every assertion is scoped to. */
async function screenPoll(
  role: 'ADMIN' | 'HR' | 'EMPLOYEE',
  poll: Poll = buildPoll(),
): Promise<HTMLElement> {
  renderPolls(role, poll);

  const heading = await screen.findByRole('heading', { name: poll.question });

  return heading.closest('div.rounded-2xl')!;
}
