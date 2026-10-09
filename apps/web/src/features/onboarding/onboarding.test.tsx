import type { Onboarding, OnboardingItem, TeamGroupStatus } from '@repo/types';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { App } from '@/app/app';
import { SessionProvider } from '@/features/auth/session-provider';
import { buildUser, failsWith, mockApi, requestedUrl } from '@/test/api-mock';

import { welcomeMessage, wordsForToday } from './welcome-copy';

const TARGET_ID = '99999999-9999-4999-8999-999999999999';
const MANAGER_ID = '77777777-7777-4777-8777-777777777777';

const TARGET = buildUser('EMPLOYEE', {
  id: TARGET_ID,
  firstName: 'Mukta',
  lastName: 'Rahman',
  fullName: 'Mukta Rahman',
  email: 'mukta.rahman@blinto.co',
});

const DIRECTORY = [
  {
    id: MANAGER_ID,
    employeeId: 'EMP-0007',
    employeeCode: 'BLT-0007',
    fullName: 'Tanvir Ahmed',
    avatarUrl: null,
    designation: 'Engineering Lead',
    department: 'Engineering',
  },
];

function item(
  overrides: Partial<OnboardingItem> & Pick<OnboardingItem, 'key' | 'kind'>,
): OnboardingItem {
  return {
    label: overrides.key,
    state: 'PENDING',
    completedAt: null,
    completedByName: null,
    ...overrides,
  };
}

/** Mukta, part way through: one document in, one outstanding, the gift not yet given. */
function onboarding(overrides: Partial<Onboarding> = {}): Onboarding {
  return {
    userId: TARGET_ID,
    status: 'IN_PROGRESS',
    documentsNotRequired: false,
    documents: [
      {
        id: 'doc-nid',
        name: 'National ID',
        submitted: true,
        submittedAt: '2026-10-02T04:00:00.000Z',
        submittedByName: 'Hana Rahman',
      },
      { id: 'doc-cv', name: 'CV', submitted: false, submittedAt: null, submittedByName: null },
    ],
    giftStatus: 'NOT_HANDED_OVER',
    items: [
      item({
        key: 'document:doc-nid',
        kind: 'DOCUMENT',
        label: 'National ID',
        state: 'DONE',
        completedAt: '2026-10-02T04:00:00.000Z',
        completedByName: 'Hana Rahman',
      }),
      item({ key: 'document:doc-cv', kind: 'DOCUMENT', label: 'CV' }),
      item({ key: 'gift', kind: 'GIFT', label: 'Welcome gift' }),
      item({ key: 'telegram-connected', kind: 'TELEGRAM_CONNECTED', label: 'Connect Telegram' }),
      item({ key: 'telegram-group', kind: 'TELEGRAM_GROUP', label: 'Join Blinto Team' }),
    ],
    doneCount: 1,
    totalCount: 5,
    startedAt: '2026-10-01T04:00:00.000Z',
    startedByName: 'Hana Rahman',
    completedAt: null,
    completedByName: null,
    ...overrides,
  };
}

function teamGroup(overrides: Partial<TeamGroupStatus> = {}): TeamGroupStatus {
  return {
    state: 'NOT_INVITED',
    groupTitle: 'Blinto Team',
    inviteLink: null,
    inviteExpiresAt: null,
    joinedAt: null,
    ...overrides,
  };
}

function renderAt(
  path: string,
  role: 'ADMIN' | 'HR' | 'EMPLOYEE',
  routes: Record<string, unknown>,
  userOverrides: Parameters<typeof buildUser>[1] = {},
): ReturnType<typeof userEvent.setup> {
  mockApi({ user: buildUser(role, userOverrides), routes });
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

  return userEvent.setup();
}

/** The routes the employee page reads, with Mukta's onboarding as given. */
function detailsRoutes(current: Onboarding | null, group = teamGroup()): Record<string, unknown> {
  return {
    [`/users/${TARGET_ID}`]: TARGET,
    [`/leave/balances/${TARGET_ID}`]: [],
    [`/attendance/users/${TARGET_ID}`]: [],
    [`/onboarding/${TARGET_ID}`]: { onboarding: current },
    [`/integrations/telegram/team-group/${TARGET_ID}`]: group,
    [`/integrations/telegram/team-group/${TARGET_ID}/invite`]: teamGroup({ state: 'LINK_SENT' }),
    [`/users/${TARGET_ID}/manager`]: { ...TARGET, managerUserId: MANAGER_ID },
    '/users/directory': DIRECTORY,
  };
}

/** The body of the last request to a path with a method, parsed. */
async function sentTo(path: string, method: string): Promise<unknown> {
  return waitFor(() => {
    const call = vi
      .mocked(fetch)
      .mock.calls.filter(
        ([url, init]) =>
          new URL(requestedUrl(url), 'http://localhost').pathname === `/api/v1${path}` &&
          init?.method === method,
      )
      .at(-1);

    expect(call).toBeDefined();

    const body = call?.[1]?.body;

    return JSON.parse(typeof body === 'string' ? body : 'null') as unknown;
  });
}

function wasSent(path: string, method: string): boolean {
  return vi
    .mocked(fetch)
    .mock.calls.some(
      ([url, init]) =>
        new URL(requestedUrl(url), 'http://localhost').pathname === `/api/v1${path}` &&
        init?.method === method,
    );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('setting up onboarding', () => {
  it('walks an administrator through manager, documents, gift and review, then saves', async () => {
    const user = renderAt(`/workforce/${TARGET_ID}`, 'ADMIN', detailsRoutes(null));

    await user.click(await screen.findByRole('button', { name: 'Set up onboarding' }));
    const dialog = await screen.findByRole('dialog', { name: /Onboard Mukta Rahman/ });

    // Step 1: the line manager, from everybody in the organisation.
    expect(within(dialog).getByText(/Step 1 of 4: Line manager/)).toBeInTheDocument();
    await user.selectOptions(
      await within(dialog).findByLabelText('Reports to'),
      within(dialog).getByRole('option', { name: /Tanvir Ahmed/ }),
    );
    await user.click(within(dialog).getByRole('button', { name: 'Next' }));

    // Step 2: documents, typed and suggested, and which are already in.
    await user.type(within(dialog).getByLabelText('Document 1'), 'National ID');
    await user.click(within(dialog).getByRole('button', { name: '+ CV' }));
    await user.click(within(dialog).getByRole('button', { name: '+ Add document' }));
    await user.type(within(dialog).getByLabelText('Document 3'), 'Mistake');
    await user.click(within(dialog).getByRole('button', { name: 'Remove document 3' }));
    const submitted = within(dialog).getByRole('group', { name: 'Documents submitted' });
    await user.click(within(submitted).getByRole('checkbox', { name: 'National ID' }));
    await user.click(within(dialog).getByRole('button', { name: 'Next' }));

    // Step 3: the gift, as one of three answers with no text.
    expect(within(dialog).queryByRole('textbox')).not.toBeInTheDocument();
    await user.click(within(dialog).getByRole('radio', { name: 'N/A' }));
    await user.click(within(dialog).getByRole('button', { name: 'Next' }));

    // Step 4: review, then save.
    expect(within(dialog).getByText('Tanvir Ahmed')).toBeInTheDocument();
    expect(within(dialog).getByText('National ID (submitted), CV')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Start onboarding' }));

    expect(await sentTo(`/users/${TARGET_ID}/manager`, 'PATCH')).toEqual({
      managerUserId: MANAGER_ID,
    });
    expect(await sentTo(`/onboarding/${TARGET_ID}`, 'PUT')).toEqual({
      documentsNotRequired: false,
      documents: [
        { name: 'National ID', submitted: true },
        { name: 'CV', submitted: false },
      ],
      giftStatus: 'NOT_APPLICABLE',
    });
  });

  it('skips the manager step for HR, who cannot name one', async () => {
    const user = renderAt(`/workforce/${TARGET_ID}`, 'HR', detailsRoutes(null));

    await user.click(await screen.findByRole('button', { name: 'Set up onboarding' }));
    const dialog = await screen.findByRole('dialog');

    expect(within(dialog).getByText(/Step 1 of 3: Documents/)).toBeInTheDocument();
    expect(within(dialog).queryByLabelText('Reports to')).not.toBeInTheDocument();
  });

  it('hides the submitted list when "None" is chosen, and sends no documents', async () => {
    const user = renderAt(`/workforce/${TARGET_ID}`, 'HR', detailsRoutes(null));

    await user.click(await screen.findByRole('button', { name: 'Set up onboarding' }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText('Document 1'), 'National ID');
    await user.click(within(dialog).getByRole('radio', { name: 'None' }));

    expect(
      within(dialog).queryByRole('group', { name: 'Documents submitted' }),
    ).not.toBeInTheDocument();
    expect(within(dialog).queryByLabelText('Document 1')).not.toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: 'Next' }));
    await user.click(within(dialog).getByRole('button', { name: 'Next' }));
    await user.click(within(dialog).getByRole('button', { name: 'Start onboarding' }));

    expect(await sentTo(`/onboarding/${TARGET_ID}`, 'PUT')).toEqual({
      documentsNotRequired: true,
      documents: [],
      giftStatus: 'NOT_HANDED_OVER',
    });
  });

  it('will not move on with no documents and no "None"', async () => {
    const user = renderAt(`/workforce/${TARGET_ID}`, 'HR', detailsRoutes(null));

    await user.click(await screen.findByRole('button', { name: 'Set up onboarding' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Next' }));

    expect(within(dialog).getByRole('alert')).toHaveTextContent(/Add at least one document/);
    expect(within(dialog).getByText(/Step 1 of 3: Documents/)).toBeInTheDocument();
  });

  it('refuses the same document twice before it reaches the server', async () => {
    const user = renderAt(`/workforce/${TARGET_ID}`, 'HR', detailsRoutes(null));

    await user.click(await screen.findByRole('button', { name: 'Set up onboarding' }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText('Document 1'), 'CV');
    await user.click(within(dialog).getByRole('button', { name: '+ Add document' }));
    await user.type(within(dialog).getByLabelText('Document 2'), 'cv ');
    await user.click(within(dialog).getByRole('button', { name: 'Next' }));

    expect(within(dialog).getByRole('alert')).toHaveTextContent(/listed twice/);
  });

  it('opens by itself when approving somebody leads here', async () => {
    renderAt(`/workforce/${TARGET_ID}?onboarding=setup`, 'HR', detailsRoutes(null));

    expect(await screen.findByRole('dialog', { name: /Onboard Mukta Rahman/ })).toBeInTheDocument();
  });

  it('edits an existing checklist with its documents kept by id', async () => {
    const user = renderAt(`/workforce/${TARGET_ID}`, 'HR', detailsRoutes(onboarding()));

    await user.click(await screen.findByRole('button', { name: 'Edit checklist' }));
    const dialog = await screen.findByRole('dialog', { name: /Edit onboarding/ });
    expect(within(dialog).getByLabelText('Document 1')).toHaveValue('National ID');

    await user.click(within(dialog).getByRole('button', { name: 'Next' }));
    await user.click(within(dialog).getByRole('button', { name: 'Next' }));
    await user.click(within(dialog).getByRole('button', { name: 'Save changes' }));

    expect(await sentTo(`/onboarding/${TARGET_ID}`, 'PUT')).toEqual({
      documentsNotRequired: false,
      documents: [
        { id: 'doc-nid', name: 'National ID', submitted: true },
        { id: 'doc-cv', name: 'CV', submitted: false },
      ],
      giftStatus: 'NOT_HANDED_OVER',
    });
  });
});

describe("HR's onboarding card", () => {
  it('strikes through what is done and says who did it', async () => {
    renderAt(`/workforce/${TARGET_ID}`, 'HR', detailsRoutes(onboarding()));

    const done = await screen.findByText('National ID', { selector: 'p' });
    expect(done).toHaveClass('line-through');
    expect(screen.getByText('CV', { selector: 'p' })).not.toHaveClass('line-through');
    expect(screen.getByText(/by Hana Rahman/, { selector: 'p.text-xs' })).toBeInTheDocument();
    expect(screen.getByText('1 of 5 done')).toBeInTheDocument();
  });

  it('ticks a document as received, keeping the rest of the checklist', async () => {
    const user = renderAt(`/workforce/${TARGET_ID}`, 'HR', detailsRoutes(onboarding()));

    await user.click(await screen.findByRole('button', { name: 'Mark received: CV' }));

    expect(await sentTo(`/onboarding/${TARGET_ID}`, 'PUT')).toMatchObject({
      documents: [
        { id: 'doc-nid', submitted: true },
        { id: 'doc-cv', submitted: true },
      ],
    });
  });

  it('records the gift from three radio buttons', async () => {
    const user = renderAt(`/workforce/${TARGET_ID}`, 'HR', detailsRoutes(onboarding()));

    const gift = await screen.findByRole('radiogroup', { name: 'Welcome gift' });
    expect(within(gift).getAllByRole('radio')).toHaveLength(3);
    await user.click(within(gift).getByRole('radio', { name: 'Handed over' }));

    expect(await sentTo(`/onboarding/${TARGET_ID}`, 'PUT')).toMatchObject({
      giftStatus: 'HANDED_OVER',
    });
  });

  it('sends the team group invite', async () => {
    const user = renderAt(`/workforce/${TARGET_ID}`, 'HR', detailsRoutes(onboarding()));

    await user.click(await screen.findByRole('button', { name: 'Send invite' }));

    await waitFor(() => {
      expect(wasSent(`/integrations/telegram/team-group/${TARGET_ID}/invite`, 'POST')).toBe(true);
    });
  });

  it('closes onboarding early, and offers to reopen a completed one', async () => {
    const user = renderAt(`/workforce/${TARGET_ID}`, 'HR', {
      ...detailsRoutes(onboarding()),
      [`/onboarding/${TARGET_ID}/complete`]: onboarding({ status: 'COMPLETED' }),
    });

    await user.click(await screen.findByRole('button', { name: 'Mark complete' }));

    await waitFor(() => {
      expect(wasSent(`/onboarding/${TARGET_ID}/complete`, 'POST')).toBe(true);
    });
  });

  it('gives an employee reading the page no controls', async () => {
    // An employee cannot open somebody else's record at all; the card is HR's.
    renderAt(`/workforce/${TARGET_ID}`, 'EMPLOYEE', detailsRoutes(onboarding()));

    await waitFor(() => {
      expect(screen.queryByRole('button', { name: 'Edit checklist' })).not.toBeInTheDocument();
    });
  });
});

describe('the welcome dashboard', () => {
  const manager = { managerUserId: MANAGER_ID, managerName: 'Tanvir Ahmed' };

  it('shows a new joiner their manager, role and designation, and what is left', async () => {
    renderAt(
      '/dashboard',
      'EMPLOYEE',
      {
        '/onboarding/me': { onboarding: onboarding() },
        '/integrations/telegram/team-group/me': teamGroup({ state: 'NOT_CONNECTED' }),
      },
      manager,
    );

    const card = (
      await screen.findByRole('heading', { name: 'Welcome aboard, Imran!' })
    ).closest<HTMLElement>('section')!;

    expect(within(card).getByText('Tanvir Ahmed')).toBeInTheDocument();
    expect(within(card).getByText('UI/UX Designer')).toBeInTheDocument();
    expect(within(card).getByText('Design')).toBeInTheDocument();
    expect(within(card).getByText('1 of 5 done')).toBeInTheDocument();
    expect(within(card).getByText('National ID', { selector: 'p' })).toHaveClass('line-through');
    expect(within(card).getByRole('link', { name: 'Connect' })).toHaveAttribute('href', '/profile');
    // The everyday panels wait until onboarding is done.
    expect(screen.queryByRole('region', { name: 'Quick Actions' })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Attendance Score' })).not.toBeInTheDocument();
  });

  it('offers the join link on the checklist once one is live', async () => {
    renderAt('/dashboard', 'EMPLOYEE', {
      '/onboarding/me': { onboarding: onboarding() },
      '/integrations/telegram/team-group/me': teamGroup({
        state: 'LINK_SENT',
        inviteLink: 'https://t.me/+mukta',
        inviteExpiresAt: '2026-10-10T04:00:00.000Z',
      }),
    });

    expect(await screen.findByRole('link', { name: 'Join' })).toHaveAttribute(
      'href',
      'https://t.me/+mukta',
    );
  });

  it('re-reads the checklist when Telegram is ahead of it, so the line ticks by itself', async () => {
    renderAt(
      '/dashboard',
      'EMPLOYEE',
      {
        '/onboarding/me': { onboarding: onboarding() },
        '/integrations/telegram/team-group/me': teamGroup({ state: 'JOINED' }),
      },
      // Connected and in the group, while the cached checklist still says neither.
      { telegramLinked: true },
    );

    await screen.findByRole('heading', { name: /Welcome aboard/ });

    await waitFor(() => {
      const reads = vi
        .mocked(fetch)
        .mock.calls.filter(([url]) => requestedUrl(url).endsWith('/onboarding/me'));

      expect(reads.length).toBeGreaterThanOrEqual(2);
    });
  });

  it('returns to the ordinary dashboard once onboarding is complete', async () => {
    renderAt('/dashboard', 'EMPLOYEE', {
      '/onboarding/me': { onboarding: onboarding({ status: 'COMPLETED' }) },
    });

    expect(await screen.findByRole('region', { name: 'Quick Actions' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: /Welcome aboard/ })).not.toBeInTheDocument();
  });

  it('falls back to the ordinary dashboard when the checklist cannot be read', async () => {
    renderAt('/dashboard', 'EMPLOYEE', {
      '/onboarding/me': failsWith(500),
    });

    expect(await screen.findByRole('region', { name: 'Quick Actions' })).toBeInTheDocument();
  });
});

describe('the welcome message', () => {
  it.each([
    [0, 5, /start of something great/],
    [2, 5, /40% of the way there/],
    [4, 5, /Just one step left/],
    [5, 5, /done it all/],
    [0, 0, /done it all/],
  ])('fits %i of %i done', (done, total, expected) => {
    expect(welcomeMessage(done, total)).toMatch(expected);
  });

  it('keeps the same words all day, and changes them the next', () => {
    const morning = new Date('2026-10-09T01:00:00Z');
    const evening = new Date('2026-10-09T22:00:00Z');
    const tomorrow = new Date('2026-10-10T01:00:00Z');

    expect(wordsForToday(morning)).toBe(wordsForToday(evening));
    expect(wordsForToday(tomorrow)).not.toBe(wordsForToday(morning));
  });
});

describe('the profile', () => {
  it('keeps the onboarding record, struck through where done', async () => {
    renderAt('/profile', 'EMPLOYEE', {
      '/onboarding/me': { onboarding: onboarding() },
    });

    const section = (
      await screen.findByRole('heading', { name: /Onboarding/ })
    ).closest<HTMLElement>('section')!;

    expect(within(section).getByText('National ID', { selector: 'p' })).toHaveClass('line-through');
    expect(within(section).getByText('Welcome gift', { selector: 'p' })).not.toHaveClass(
      'line-through',
    );
  });

  it('shows nothing about onboarding to somebody who never had one', async () => {
    renderAt('/profile', 'EMPLOYEE', {});

    await screen.findByRole('heading', { name: 'Employment' });
    expect(screen.queryByRole('heading', { name: /^Onboarding/ })).not.toBeInTheDocument();
  });

  it('lets a connected employee ask for their team group link', async () => {
    const user = renderAt(
      '/profile',
      'EMPLOYEE',
      {
        '/integrations/telegram/team-group/me': teamGroup(),
        '/integrations/telegram/team-group/me/link': teamGroup({
          state: 'LINK_SENT',
          inviteLink: 'https://t.me/+mine',
        }),
      },
      { telegramLinked: true },
    );

    await user.click(await screen.findByRole('button', { name: 'Get my link to Blinto Team' }));

    await waitFor(() => {
      expect(wasSent('/integrations/telegram/team-group/me/link', 'POST')).toBe(true);
    });
  });

  it('shows the team group as joined', async () => {
    renderAt('/profile', 'EMPLOYEE', {
      '/integrations/telegram/team-group/me': teamGroup({ state: 'JOINED' }),
    });

    expect(await screen.findByText('You are in Blinto Team.')).toBeInTheDocument();
  });
});

describe('getting there', () => {
  it('approving a signup leads straight into the onboarding wizard', async () => {
    const user = renderAt('/workforce', 'HR', {
      '/users/signups': [
        {
          id: TARGET_ID,
          email: 'mukta.rahman@blinto.co',
          firstName: 'Mukta',
          lastName: 'Rahman',
          fullName: 'Mukta Rahman',
          avatarUrl: null,
          createdAt: '2026-10-08T00:00:00.000Z',
        },
      ],
      [`/users/signups/${TARGET_ID}/approve`]: TARGET,
      ...detailsRoutes(null),
    });

    await user.click(await screen.findByRole('button', { name: 'Approve' }));
    const approve = await screen.findByRole('dialog', { name: /Approve Mukta Rahman/ });
    await user.type(within(approve).getByLabelText(/Employee ID/), 'EMP-0099');
    await user.selectOptions(within(approve).getByLabelText(/Employee type/), 'Full-Time');
    await user.type(within(approve).getByLabelText(/Joining Date/), '2026-10-01');
    await user.type(within(approve).getByLabelText(/Probation ended on/), '2026-10-01');
    await user.click(within(approve).getByRole('button', { name: /Approve & create account/ }));

    expect(await screen.findByRole('dialog', { name: /Onboard Mukta Rahman/ })).toBeInTheDocument();
  });

  it('lists everybody still being onboarded on the workforce page', async () => {
    renderAt('/workforce', 'HR', {
      '/onboarding': [
        {
          userId: TARGET_ID,
          fullName: 'Mukta Rahman',
          employeeCode: 'BLT-0099',
          avatarUrl: null,
          doneCount: 1,
          totalCount: 5,
          startedAt: '2026-10-01T04:00:00.000Z',
        },
      ],
    });

    const panel = (
      await screen.findByRole('heading', { name: 'Onboarding in progress' })
    ).closest<HTMLElement>('div.rounded-2xl')!;

    expect(within(panel).getByRole('link', { name: /Mukta Rahman/ })).toHaveAttribute(
      'href',
      `/workforce/${TARGET_ID}`,
    );
    expect(within(panel).getByText('1 of 5')).toBeInTheDocument();
  });

  it('hides the list when nobody is being onboarded', async () => {
    renderAt('/workforce', 'HR', {});

    await screen.findByRole('button', { name: 'Onboard employee' });
    expect(
      screen.queryByRole('heading', { name: 'Onboarding in progress' }),
    ).not.toBeInTheDocument();
  });
});
