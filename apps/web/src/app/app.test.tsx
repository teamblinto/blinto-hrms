import { effectivePermissions } from '@repo/types';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { SessionProvider } from '@/features/auth/session-provider';
import { buildDashboard, buildUser, mockApi } from '@/test/api-mock';

import { App } from './app';

function renderApp(initialEntry = '/'): void {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });

  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[initialEntry]}>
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

describe('App', () => {
  it('holds a bootstrap account at the change-password screen and nowhere else', async () => {
    // The seeded administrator arrives with a password that is written down in the project, so
    // the whole application has to be out of reach until it is replaced. The server enforces
    // this too -- `PasswordChangeGuard` refuses every route -- and this is the client half:
    // the gate replaces the outlet, so the app shell never mounts and none of its queries run.
    mockApi({ user: buildUser('ADMIN', { mustChangePassword: true }) });
    renderApp('/dashboard');

    expect(await screen.findByLabelText(/current password/i)).toBeInTheDocument();

    // Not merely "the dashboard is absent": the navigation itself must not be reachable,
    // otherwise the account could click straight past the gate.
    expect(screen.queryByRole('navigation', { name: /main/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: /today’s status/i })).not.toBeInTheDocument();
  });

  it('does not gate an ordinary account', async () => {
    mockApi({ user: buildUser('ADMIN') });
    renderApp('/dashboard');

    expect(await screen.findByRole('heading', { name: /today’s status/i })).toBeInTheDocument();
    expect(screen.queryByLabelText(/current password/i)).not.toBeInTheDocument();
  });

  it('shows the sign-in form without the brand panel, which is desktop-only', async () => {
    mockApi({ user: null });
    renderApp('/login');

    expect(await screen.findByRole('heading', { name: /^sign in$/i })).toBeInTheDocument();

    /*
     * The brand panel is present in the markup but carries `hidden lg:flex`, so a phone gets
     * the form alone. Asserted through the class rather than by measuring, because jsdom does
     * not evaluate media queries -- what can be checked is that the element opts out below
     * `lg` and back in at it, which is the whole of the rule.
     */
    const heading = screen.getByRole('heading', { name: /everything hr, in one place/i });
    const panel = heading.closest('section');
    expect(panel).not.toBeNull();
    expect(panel?.className).toContain('hidden');
    expect(panel?.className).toContain('lg:flex');
  });

  it('keeps the Blinto logo on the sign-in screen for a phone', async () => {
    // Hiding the panel would otherwise leave mobile completely unbranded, so the form carries
    // its own logo -- and only below `lg`, since two logos on one screen is one too many.
    mockApi({ user: null });
    renderApp('/login');

    await screen.findByRole('heading', { name: /^sign in$/i });

    const logos = screen.getAllByAltText('Blinto');
    expect(logos.length).toBeGreaterThanOrEqual(2);
    expect(logos.some((logo) => logo.className.includes('lg:hidden'))).toBe(true);
  });

  it('lets a password be revealed on the sign-in form', async () => {
    // The one place it matters most: a password typed blind is the commonest reason a correct
    // password is reported as wrong, and this form had no way to check what had been typed.
    const user = userEvent.setup();
    mockApi({ user: null });
    renderApp('/login');

    const field = await screen.findByLabelText('Password');
    expect(field).toHaveAttribute('type', 'password');

    await user.click(screen.getByRole('button', { name: /show password/i }));
    expect(field).toHaveAttribute('type', 'text');
  });

  it('lets a password be revealed on the forced-change screen', async () => {
    const user = userEvent.setup();
    mockApi({ user: buildUser('ADMIN', { mustChangePassword: true }) });
    renderApp('/dashboard');

    await screen.findByLabelText(/current password/i);

    // Three fields, so three independent toggles -- revealing one must not reveal the others.
    const toggles = screen.getAllByRole('button', { name: /show password/i });
    expect(toggles).toHaveLength(3);

    await user.click(toggles[0]!);
    expect(screen.getByLabelText(/current password/i)).toHaveAttribute('type', 'text');
    expect(screen.getByLabelText(/^new password/i)).toHaveAttribute('type', 'password');
  });

  it('sends anonymous visitors to the login screen', async () => {
    mockApi({ user: null });
    renderApp('/dashboard');

    expect(await screen.findByRole('heading', { name: /^sign in$/i })).toBeInTheDocument();
  });

  it('restores an existing session without signing in again', async () => {
    // The session lives in an httpOnly cookie, so a reload is a fresh `/auth/me`.
    mockApi({ user: buildUser('EMPLOYEE') });
    renderApp('/dashboard');

    expect(await screen.findByRole('heading', { name: /today’s status/i })).toBeInTheDocument();
    // A second panel, so the assertion is about the dashboard composing rather than about
    // one card rendering. The per-leave-type balances moved to My Leaves with the redesign;
    // the hero carries the headline figure and Quick Actions is what replaced the card here.
    expect(screen.getByRole('heading', { name: /quick actions/i })).toBeInTheDocument();
  });

  it('signs in with credentials and lands on the dashboard', async () => {
    const user = userEvent.setup();
    // Signed out to begin with, so `/auth/me` answers 401 and the form is reachable;
    // the login call then establishes the session.
    mockApi({ user: null });
    renderApp('/login');

    await user.type(await screen.findByLabelText(/email/i), 'imran.hossain@blinto.co');
    await user.type(screen.getByLabelText('Password'), 'Corr3ct-Horse-Battery');
    await user.click(screen.getByRole('button', { name: /^sign in$/i }));

    expect(await screen.findByRole('heading', { name: /today’s status/i })).toBeInTheDocument();
  });

  it('reports a rejected sign-in without leaving the page', async () => {
    const user = userEvent.setup();
    mockApi({ user: null });
    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Promise.resolve(
          new Response(
            JSON.stringify({
              statusCode: 401,
              code: 'INVALID_CREDENTIALS',
              message: 'Invalid email or password.',
            }),
            { status: 401, headers: { 'Content-Type': 'application/json' } },
          ),
        ),
      ),
    );
    renderApp('/login');

    await user.type(await screen.findByLabelText(/email/i), 'wrong@blinto.co');
    await user.type(screen.getByLabelText('Password'), 'nope');
    await user.click(screen.getByRole('button', { name: /^sign in$/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/invalid email or password/i);
    expect(screen.getByRole('heading', { name: /^sign in$/i })).toBeInTheDocument();
  });

  it('renders the dashboard from the API rather than from fixtures', async () => {
    mockApi({ user: buildUser('EMPLOYEE') });
    renderApp('/dashboard');

    // 2 days taken of the 15 granted, which is what the balance endpoint returned.
    expect(await screen.findByText('/15')).toBeInTheDocument();
    // 26,580 seconds formatted as the design's "Working Hours" value.
    expect(screen.getByText('7h 23m')).toBeInTheDocument();
    // A colleague from the workforce endpoint, not from the fixture roster.
    expect(screen.getByText('Abu Sayem')).toBeInTheDocument();
  });

  it('adds the leave types up into one figure, days taken over days granted', async () => {
    // Three types, one number. The tile used to give three columns for a reader to add up,
    // and before that showed the first type alone -- two of three answers missing.
    const dashboard = buildDashboard('EMPLOYEE');
    const annual = dashboard.balances[0]!;
    mockApi({
      user: buildUser('EMPLOYEE'),
      routes: {
        '/dashboard/me': {
          ...dashboard,
          balances: [
            annual,
            {
              ...annual,
              leaveTypeId: 'c',
              leaveTypeName: 'Casual Leave',
              leaveTypeCode: 'CASUAL',
              allocated: 10,
              used: 4,
              remaining: 6,
            },
            {
              ...annual,
              leaveTypeId: 's',
              leaveTypeName: 'Sick Leave',
              leaveTypeCode: 'SICK',
              allocated: 3,
              used: 0,
              remaining: 3,
            },
          ],
        },
      },
    });
    renderApp('/dashboard');

    // 2 + 4 + 0 taken, of 15 + 10 + 3 granted.
    const tile = (await screen.findByText('Leave Balance')).closest('div')!.parentElement!;

    expect(tile).toHaveTextContent('6/28');
    // Said in words, because the figure reverses what this tile used to mean.
    expect(within(tile).getByText('Days taken')).toBeInTheDocument();
  });

  it('quotes whoever the server picked for today, marks and dash included', async () => {
    mockApi({
      user: buildUser('EMPLOYEE'),
      routes: {
        '/dashboard/me': {
          ...buildDashboard('EMPLOYEE'),
          quote: { author: 'Paul Graham', text: 'Make something people want.' },
        },
      },
    });
    renderApp('/dashboard');

    // Stored bare and decorated here, so a row typed without quotation marks cannot render
    // unquoted beside the ones that were.
    expect(await screen.findByText('“Make something people want.”')).toBeInTheDocument();
    expect(screen.getByText('— Paul Graham')).toBeInTheDocument();
  });

  it('leaves the strip out when no quotations are configured', async () => {
    // An unseeded database. A hard-coded fallback would hide that the seed never ran.
    mockApi({
      user: buildUser('EMPLOYEE'),
      routes: { '/dashboard/me': { ...buildDashboard('EMPLOYEE'), quote: null } },
    });
    renderApp('/dashboard');

    await screen.findByRole('heading', { name: /today’s status/i });

    expect(screen.queryByRole('figure')).not.toBeInTheDocument();
  });

  it('shortens the wordmark to HRMS when the sidebar is collapsed', async () => {
    const user = userEvent.setup();
    // The toggle asks the viewport whether it is collapsing a rail or opening a drawer, and
    // jsdom answers every media query with `false`. Stated here so the click takes the
    // desktop branch, which is the one this test is about.
    vi.stubGlobal(
      'matchMedia',
      vi.fn(() => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() })),
    );
    mockApi({ user: buildUser('EMPLOYEE') });
    renderApp('/dashboard');

    const home = await screen.findByRole('link', { name: /blinto hrms home/i });
    expect(home).toHaveTextContent('Blinto HRMS');
    expect(within(home).getByText('Blinto').className).not.toContain('lg:hidden');

    await user.click(screen.getByRole('button', { name: /collapse navigation/i }));

    // Asserted through the class rather than by measuring: jsdom evaluates no media queries,
    // and the rule being tested is that the first word opts out from `lg` up -- below that
    // the sidebar is a drawer, not a rail, and the name stays whole.
    expect(within(home).getByText('Blinto').className).toContain('lg:hidden');
    expect(home).toHaveTextContent('HRMS');
  });

  it('opens the page behind each hero tile from its icon', async () => {
    const user = userEvent.setup();
    mockApi({ user: buildUser('EMPLOYEE') });
    renderApp('/dashboard');

    await user.click(await screen.findByRole('link', { name: /open your leave requests/i }));
    expect(await screen.findByRole('heading', { name: /request history/i })).toBeInTheDocument();
  });

  it('puts the card you can act on before the ones about everybody else', async () => {
    /*
     * Document order, which is what decides the stacked layout on a phone and what a screen
     * reader and the tab key follow on every layout.
     *
     * Today's Status is the only card on the dashboard with a control on it. Below xl the
     * grid is a single column, so leaving it after the two panels of other people's
     * whereabouts meant scrolling most of a phone screen to reach Clock In. Asserted here
     * rather than trusted to a CSS order property precisely because order would move it
     * visually and leave it last for anybody not using a mouse.
     */
    mockApi({ user: buildUser('EMPLOYEE') });
    renderApp('/dashboard');

    // The card writes a typographic apostrophe, so the dot matches either character rather
    // than pinning the test to which one somebody happened to type.
    const today = await screen.findByRole('heading', { name: /today.s status/i });
    const workforce = screen.getByRole('heading', { name: /workforce status/i });

    expect(today.compareDocumentPosition(workforce)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  it('hides manager-only navigation from employees', async () => {
    mockApi({ user: buildUser('EMPLOYEE') });
    renderApp('/dashboard');

    const sidebar = await screen.findByRole('navigation', { name: /main/i });

    expect(
      within(sidebar).queryByRole('link', { name: /team operations/i }),
    ).not.toBeInTheDocument();
    // A role-agnostic section is still there, so the assertion above is about permissions
    // rather than about the sidebar being empty.
    expect(within(sidebar).getByRole('link', { name: /leaves/i })).toBeInTheDocument();
  });

  it('shows payroll to nobody while the section is hidden', async () => {
    // Hidden for every role, not gated by one: the screens run on fixtures, so a link to
    // invented salary figures would be worse than a missing menu item.
    mockApi({ user: buildUser('ADMIN') });
    renderApp('/dashboard');

    const sidebar = await screen.findByRole('navigation', { name: /main/i });

    expect(within(sidebar).queryByRole('link', { name: /payroll/i })).not.toBeInTheDocument();
  });

  it('gives HR the workforce and team operations entries', async () => {
    mockApi({ user: buildUser('HR') });
    renderApp('/dashboard');

    const sidebar = await screen.findByRole('navigation', { name: /main/i });

    expect(within(sidebar).getByRole('link', { name: /team operations/i })).toBeInTheDocument();
    expect(within(sidebar).getByRole('link', { name: /workforce/i })).toBeInTheDocument();
  });

  it('redirects employees away from manager-only routes', async () => {
    mockApi({ user: buildUser('EMPLOYEE') });
    renderApp('/workforce');

    expect(await screen.findByRole('heading', { name: /today’s status/i })).toBeInTheDocument();
  });

  it('opens a manager-only section to an employee who has been granted it', async () => {
    // The sidebar and the route both read the resolved list, not the role: an employee an
    // administrator has handed `leave:approve` gets Team Operations, and nothing else.
    //
    // Resolved through `effectivePermissions` rather than pushed onto the array, because the
    // grant implies the team-scoped capability the section is actually guarded by. Appending
    // the one string would build a list the server cannot produce, and the test would then be
    // about the fixture rather than about the rule.
    const employee = buildUser('EMPLOYEE');
    mockApi({
      user: {
        ...employee,
        permissions: effectivePermissions('EMPLOYEE', [
          { granted: true, permission: 'leave:approve' },
        ]),
      },
    });
    renderApp('/team-operations');

    const sidebar = await screen.findByRole('navigation', { name: /main/i });

    expect(within(sidebar).getByRole('link', { name: /team operations/i })).toBeInTheDocument();
    expect(within(sidebar).queryByRole('link', { name: /workforce/i })).not.toBeInTheDocument();
    // And the route itself opened rather than bouncing to the dashboard.
    expect(await screen.findByRole('heading', { name: /team operations/i })).toBeInTheDocument();
  });

  it('shows the Permissions entry to administrators alone', async () => {
    mockApi({ user: buildUser('HR') });
    renderApp('/dashboard');

    const sidebar = await screen.findByRole('navigation', { name: /main/i });

    expect(within(sidebar).queryByRole('link', { name: /permissions/i })).not.toBeInTheDocument();
  });

  it('gives an administrator the Permissions entry', async () => {
    mockApi({ user: buildUser('ADMIN') });
    renderApp('/dashboard');

    const sidebar = await screen.findByRole('navigation', { name: /main/i });

    expect(within(sidebar).getByRole('link', { name: /permissions/i })).toBeInTheDocument();
  });

  it('shows today’s late arrivals with a monthly tally, to HR', async () => {
    mockApi({ user: buildUser('HR') });
    renderApp('/dashboard');

    expect(await screen.findByRole('heading', { name: /late today/i })).toBeInTheDocument();
    expect(screen.getByText('Mukta Rahman')).toBeInTheDocument();
    // 18 minutes past the point lateness begins, and their third late day this month.
    expect(screen.getByText(/18m late/)).toBeInTheDocument();
    expect(screen.getByTitle(/3 late days in August 2026/i)).toBeInTheDocument();
  });

  it('does not show an employee who else was late today', async () => {
    /*
     * Who arrived late, and how far past their threshold, is somebody's record rather than a
     * shared fact about the day -- and it is read by the people whose job it is to act on it.
     * The board beside it stays open to everybody, because "who is in right now" is how you
     * find a colleague.
     *
     * The server sends `lateToday` as null to an employee, so the panel is absent rather
     * than hidden: the names never reach the browser, where a hidden panel could still be
     * read out of the response.
     */
    mockApi({ user: buildUser('EMPLOYEE') });
    renderApp('/dashboard');

    // The dashboard has painted, so the absence below is the rule and not a slow render.
    expect(await screen.findByRole('heading', { name: /workforce status/i })).toBeInTheDocument();

    expect(screen.queryByRole('heading', { name: /late today/i })).not.toBeInTheDocument();
    expect(screen.queryByText('Mukta Rahman')).not.toBeInTheDocument();
  });

  it('tells an employee how late they were, on their own card', async () => {
    // Their own lateness is theirs to see: it is the one thing the Late Today panel would
    // have told them that they still need to know.
    const dashboard = buildDashboard('EMPLOYEE');

    mockApi({
      user: buildUser('EMPLOYEE'),
      routes: {
        '/dashboard/me': {
          ...dashboard,
          today: { ...dashboard.today, attendanceStatus: 'LATE', minutesLate: 18 },
        },
      },
    });
    renderApp('/dashboard');

    // Scoped to the card, because the hero tile now carries the same verdict at a glance.
    // The minutes are this card's alone -- the hero deliberately does not repeat them.
    const status = await screen.findByRole('region', { name: /today’s status/i });

    expect(within(status).getByText('Late')).toBeInTheDocument();
    expect(within(status).getByText('18m late')).toBeInTheDocument();
  });

  it('separates the grace period from being on time', async () => {
    // BUFFER used to read as "On Time", which told somebody their arrival was earlier than
    // it was and left the grace period invisible to the only person it is granted to.
    const dashboard = buildDashboard('EMPLOYEE');

    mockApi({
      user: buildUser('EMPLOYEE'),
      routes: {
        '/dashboard/me': {
          ...dashboard,
          today: { ...dashboard.today, attendanceStatus: 'BUFFER', minutesLate: null },
        },
      },
    });
    renderApp('/dashboard');

    const status = await screen.findByRole('region', { name: /today’s status/i });

    expect(within(status).getByText('Within Grace')).toBeInTheDocument();
    // Absence is asserted across the whole page, which is the stronger claim: nothing
    // anywhere may tell them they were on time.
    expect(screen.queryByText('On Time')).not.toBeInTheDocument();
    // Nothing to charge them for: the grace period is granted, not counted.
    expect(screen.queryByText(/late$/)).not.toBeInTheDocument();
  });

  it('asks only for the signed-in employee’s leave, even as HR', async () => {
    // The regression this guards: the list endpoint returns *everybody* when given no
    // `userId` and the caller holds `leave:read:any`. An unscoped request therefore put the
    // whole organisation's leave on a screen headed "My Leaves", and offered HR an Edit
    // control on requests the API would refuse to let them change.
    const hr = buildUser('HR');
    mockApi({ user: hr });
    renderApp('/leaves');

    await screen.findByRole('heading', { name: /request history/i });

    // The client calls `fetch` with a `URL`, so read `href`. Stringifying a `RequestInfo`
    // blindly can yield "[object Object]" and the assertion would pass on nonsense.
    const requested = vi
      .mocked(globalThis.fetch)
      .mock.calls.map(([input]) => {
        if (input instanceof URL) return input.href;

        return typeof input === 'string' ? input : input.url;
      })
      .find((url) => url.includes('/leave/requests?'));

    expect(requested).toContain(`userId=${hr.id}`);
  });
});
