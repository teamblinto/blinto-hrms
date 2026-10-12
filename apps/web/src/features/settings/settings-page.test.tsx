import type { ApiKey, AttendancePolicy, AttendancePolicyRules } from '@repo/types';
import { DEFAULT_DIRECT_WELCOME, DEFAULT_GROUP_WELCOME } from '@repo/types';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { App } from '@/app/app';
import { SessionProvider } from '@/features/auth/session-provider';
import { buildUser, LEAVE_TYPES, mockApi, requestedUrl } from '@/test/api-mock';

/**
 * One version's rules, which both fixtures below are built from.
 *
 * Typed as the published contract rather than as a loose object, so a field added or renamed
 * on the wire stops this file compiling instead of quietly reaching the screen as undefined.
 */
const RULES: AttendancePolicyRules = {
  id: '77777777-7777-4777-8777-777777777777',
  name: 'Standard Shift',
  workStartTime: '09:00:00',
  workEndTime: '18:00:00',
  onTimeUntil: '09:30:00',
  bufferUntil: '09:45:00',
  // Sunday to Thursday, so the weekend is Friday and Saturday.
  workingDays: [7, 1, 2, 3, 4],
  breaks: [
    {
      id: '88888888-8888-4888-8888-888888888888',
      name: 'Lunch',
      startTime: '13:00:00',
      endTime: '14:00:00',
    },
  ],
  effectiveFrom: '2026-01-01',
  version: 3,
};

// Nothing queued behind today's rules, which is the ordinary state.
const POLICY: AttendancePolicy = { ...RULES, scheduled: null };

/** The same day with a change saved for a later date -- what used to be shown as current. */
const POLICY_WITH_SCHEDULED: AttendancePolicy = {
  ...RULES,
  scheduled: {
    ...RULES,
    id: '99999999-9999-4999-8999-999999999999',
    workEndTime: '17:00:00',
    effectiveFrom: '2026-12-01',
    version: 4,
  },
};

const ORGANIZATION = {
  organizationName: 'Blinto',
  timezone: 'Asia/Dhaka',
  employeeCodePrefix: 'BLT',
  leaveYearStartMonth: 1,
  currencyCode: 'BDT',
};

/**
 * The routes the settings screen reads. Supplied explicitly because the mock answers 404 for
 * anything it was not given, so a screen calling a URL nobody expected fails the test rather
 * than rendering an empty panel that looks fine.
 */
const SETTINGS_ROUTES = {
  '/configuration/attendance-policy': POLICY,
  '/configuration/holidays': [],
  '/configuration/organization': ORGANIZATION,
};

function renderSettings(
  role: 'ADMIN' | 'HR' | 'EMPLOYEE',
  routes: Record<string, unknown> = SETTINGS_ROUTES,
): void {
  mockApi({ user: buildUser(role), routes });

  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });

  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/settings']}>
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

describe('settings screen', () => {
  it('is reachable at /settings and opens on leave types', async () => {
    renderSettings('HR');

    expect(await screen.findByRole('heading', { name: /^leave types$/i })).toBeInTheDocument();
    // Awaited separately from the heading: the panel header renders while the list is still
    // in flight, so a synchronous query here would race the request rather than test it.
    expect(
      await screen.findByText(`${String(LEAVE_TYPES[0]!.defaultDays)} days`),
    ).toBeInTheDocument();
  });

  it('lets HR add a leave type and set its days and payment', async () => {
    const user = userEvent.setup();
    renderSettings('HR');

    await user.click(await screen.findByRole('button', { name: /add leave type/i }));

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByLabelText(/name/i)).toBeInTheDocument();
    expect(within(dialog).getByLabelText(/days per year/i)).toBeInTheDocument();
    expect(within(dialog).getByRole('switch', { name: /paid leave/i })).toBeInTheDocument();

    // The machine identifier is derived from the name rather than typed, and shown back so
    // it is never a surprise after the fact.
    await user.type(within(dialog).getByLabelText(/name/i), 'Study Leave');
    expect(within(dialog).getByText(/STUDY/)).toBeInTheDocument();
  });

  it('shows the shift, the arrival cutoff, and the slots as they stand', async () => {
    const user = userEvent.setup();
    renderSettings('HR');

    await user.click(await screen.findByRole('tab', { name: /shift & working days/i }));

    expect(await screen.findByText('9:00 am – 6:00 pm')).toBeInTheDocument();
    expect(screen.getByText('9:30 am')).toBeInTheDocument();
    expect(screen.getByText('9:45 am')).toBeInTheDocument();
    // The weekend is stated in words, not as the ISO numbers it is stored as.
    expect(screen.getByText('Friday and Saturday')).toBeInTheDocument();
    expect(screen.getByText(/Lunch/)).toBeInTheDocument();
  });

  it('shows a scheduled change beside the rules in force, not instead of them', async () => {
    /*
     * The reported bug. A shift end saved here did not become the time the Telegram
     * reminders used, because the screen showed the newest version -- which starts on a
     * future date -- as though it were current. Lateness and the reminders read the version
     * actually in force, so a reminder arrived at the old shift end and nothing on this
     * screen could explain why.
     *
     * Both facts now, each labelled: the day being judged today, and the change waiting.
     */
    const user = userEvent.setup();
    renderSettings('HR', {
      ...SETTINGS_ROUTES,
      '/configuration/attendance-policy': POLICY_WITH_SCHEDULED,
    });

    await user.click(await screen.findByRole('tab', { name: /shift & working days/i }));

    // In force, and named as what the reminders follow.
    expect(await screen.findByText('9:00 am – 6:00 pm')).toBeInTheDocument();
    expect(screen.getByText(/the Telegram shift reminders are sent from/i)).toBeInTheDocument();

    // And the change, with its date and the fact that it is not in use yet.
    expect(screen.getByText('A change starts on 2026-12-01')).toBeInTheDocument();
    expect(
      screen.getByText(/9:00 am – 5:00 pm.*Until that date, lateness and the shift reminders/is),
    ).toBeInTheDocument();
  });

  it('opens the editor on the scheduled change, so correcting it does not discard it', async () => {
    /*
     * Saving rewrites a version that has not started, so a form pre-filled from the rules in
     * force would silently undo the pending change. It also opens on that change's own date
     * rather than proposing a new one.
     */
    const user = userEvent.setup();
    renderSettings('HR', {
      ...SETTINGS_ROUTES,
      '/configuration/attendance-policy': POLICY_WITH_SCHEDULED,
    });

    await user.click(await screen.findByRole('tab', { name: /shift & working days/i }));
    await user.click(await screen.findByRole('button', { name: /change shift & working days/i }));

    expect(await screen.findByLabelText(/shift end/i)).toHaveValue('17:00');
    expect(screen.getByLabelText(/in force from/i)).toHaveValue('2026-12-01');
  });

  it('offers today as the date a change starts, so it applies immediately', async () => {
    /*
     * The other half of the same bug: the date field insisted on tomorrow, so a shift typed
     * here could not be the one reminders used on the day somebody was watching for it.
     * Today is safe -- attendance records point at the version they were judged against.
     */
    const user = userEvent.setup();
    renderSettings('HR');

    await user.click(await screen.findByRole('tab', { name: /shift & working days/i }));
    await user.click(await screen.findByRole('button', { name: /change shift & working days/i }));

    const expected = new Intl.DateTimeFormat('en-CA', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
    const field = await screen.findByLabelText(/in force from/i);

    expect(field).toHaveValue(expected);
    expect(field).toHaveAttribute('min', expected);
    expect(screen.getByText(/Today, so these times apply from now/i)).toBeInTheDocument();
  });

  it('reads the arrival bands back with the minute each one starts on', async () => {
    /*
     * The question anybody typing these times has: does the minute I wrote down count?
     *
     * It does -- each threshold includes its own minute -- so with last arrival 9:30 and
     * late after 9:45, the buffer runs 9:31 to 9:45 and lateness starts at 9:46. Written as
     * "9:30 - 9:45" and "after 9:45", the screen claimed 9:30 for the on-time window and the
     * buffer at once and left the reader guessing about 9:45.
     */
    const user = userEvent.setup();
    renderSettings('HR');

    await user.click(await screen.findByRole('tab', { name: /shift & working days/i }));
    // The bands are the editor's read-back of what the fields currently say, so they appear
    // where somebody is actually choosing the times.
    await user.click(await screen.findByRole('button', { name: /change shift & working days/i }));

    expect(await screen.findByText('9:31 am – 9:45 am')).toBeInTheDocument();
    expect(screen.getByText('from 9:46 am')).toBeInTheDocument();
    expect(screen.getByText('until 9:30 am')).toBeInTheDocument();
    // And it says so in prose too, because this is the rule people ask about.
    expect(
      screen.getByText(/9:45 am is still within the buffer; 9:46 am counts as one minute late/i),
    ).toBeInTheDocument();
  });

  it('lets any slot be renamed, retimed, or removed -- none are privileged', async () => {
    const user = userEvent.setup();
    renderSettings('HR');

    await user.click(await screen.findByRole('tab', { name: /shift & working days/i }));
    await user.click(await screen.findByRole('button', { name: /change shift/i }));

    expect(await screen.findByLabelText(/last arrival time/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/buffer time/i)).toBeInTheDocument();

    const slots = screen.getByRole('group', { name: /daily slots/i });

    // The stored policy has Lunch and nothing else, so that is exactly what shows: the form
    // does not invent slots the organisation removed.
    expect(within(slots).getAllByLabelText(/slot name/i)).toHaveLength(1);
    expect(within(slots).getByRole('button', { name: /remove lunch/i })).toBeInTheDocument();

    // Lunch is removable like any other slot, and an empty schedule is a legitimate answer.
    await user.click(within(slots).getByRole('button', { name: /remove lunch/i }));
    expect(within(slots).queryByLabelText(/slot name/i)).not.toBeInTheDocument();
    expect(within(slots).getByText(/no slots/i)).toBeInTheDocument();
  });

  it('merges two slots into one by renaming and retiming it', async () => {
    const user = userEvent.setup();
    renderSettings('HR');

    await user.click(await screen.findByRole('tab', { name: /shift & working days/i }));
    await user.click(await screen.findByRole('button', { name: /change shift/i }));

    const slots = await screen.findByRole('group', { name: /daily slots/i });

    // An office running one combined break rather than a separate lunch and game hour:
    // rename the row it has and widen its window. Nothing blocks it.
    const name = within(slots).getByLabelText(/slot name/i);
    await user.clear(name);
    await user.type(name, 'Lunch & Game');

    expect(within(slots).getByDisplayValue('Lunch & Game')).toBeInTheDocument();
    expect(within(slots).getByRole('button', { name: /remove lunch & game/i })).toBeInTheDocument();
  });

  it('offers a suggestion only while that slot is absent, so it cannot be duplicated', async () => {
    const user = userEvent.setup();
    renderSettings('HR');

    await user.click(await screen.findByRole('tab', { name: /shift & working days/i }));
    await user.click(await screen.findByRole('button', { name: /change shift/i }));

    const slots = await screen.findByRole('group', { name: /daily slots/i });

    // Lunch is already stored, so it is not offered; Game is not, so it is.
    expect(within(slots).queryByRole('button', { name: /^\+ Lunch$/ })).not.toBeInTheDocument();

    await user.click(within(slots).getByRole('button', { name: /^\+ Game$/ }));
    expect(within(slots).getAllByLabelText(/slot name/i)).toHaveLength(2);
    // Having been added, it stops being offered.
    expect(within(slots).queryByRole('button', { name: /^\+ Game$/ })).not.toBeInTheDocument();
  });

  it('lets HR change how long to wait before chasing somebody', async () => {
    /*
     * The waits are a judgement about the office rather than about the software -- an
     * organisation whose commute varies by an hour wants the nudge later than one with a
     * fifteen-minute grace period -- which is why they are settings and not constants.
     *
     * The shift times are deliberately not on this tab: reminders are measured from the
     * attendance policy next door, so moving a shift moves its reminders with it.
     */
    const user = userEvent.setup();
    renderSettings('HR');

    await user.click(await screen.findByRole('tab', { name: /^reminders$/i }));

    expect(await screen.findByLabelText(/chase a missing clock-in after/i)).toHaveValue(30);
    expect(screen.getByLabelText(/chase a missing clock-out after/i)).toHaveValue(30);
    expect(screen.getByRole('button', { name: /turn reminders off/i })).toBeInTheDocument();
  });

  /** The reminders tab, with the bot state the test cares about. */
  async function openReminders(
    role: 'ADMIN' | 'HR' | 'EMPLOYEE',
    reminders?: Record<string, unknown>,
    /** Further routes, for the panels that read more than the reminder settings. */
    extra: Record<string, unknown> = {},
  ): Promise<void> {
    const user = userEvent.setup();

    mockApi({
      user: buildUser(role),
      routes: {
        ...SETTINGS_ROUTES,
        '/configuration/telegram-group': {
          url: 'https://t.me/blinto_hrms_bot?startgroup=grouptoken',
          command: '/start grouptoken',
          expiresAt: '2026-09-03T10:15:00.000Z',
        },
        ...(reminders ? { '/configuration/reminders': reminders } : {}),
        ...extra,
      },
    });

    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/settings']}>
          <SessionProvider>
            <App />
          </SessionProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    await user.click(await screen.findByRole('tab', { name: /^reminders$/i }));
  }

  it('says outright when nothing can be sent, rather than reading as switched on', async () => {
    // Switched off and unable to send are different states. A switch reading "on" above a
    // channel with no bot behind it is a screen that lies, and the first anybody would learn
    // of it is that the reminders never arrived.
    await openReminders('HR', {
      enabled: true,
      clockInReminderMinutes: 30,
      clockOutReminderMinutes: 30,
      telegramConfigured: false,
      telegramBotUsername: null,
      telegramTokenManaged: false,
    });

    expect(await screen.findByText(/no telegram bot is set up yet/i)).toBeInTheDocument();
  });

  it('keeps the leave summary and the clock-in feed as two separate groups', async () => {
    /*
     * The separation is the point of the second group, so the screen has to make it
     * obvious. One bot serves both -- a bot can be in any number of chats -- and the
     * server refuses connecting one chat to both, because a leave summary posted into a
     * room filling up with arrivals would be missed by the people who needed it.
     *
     * The buttons are named for which feed, not both "Connect a group": two buttons
     * reading the same thing are told apart only by the heading above them, which is
     * exactly the context a screen reader announcing a button does not carry.
     */
    const user = userEvent.setup();
    renderSettings('ADMIN');

    await user.click(await screen.findByRole('tab', { name: /reminders/i }));

    expect(await screen.findByText('Group feed')).toBeInTheDocument();
    expect(screen.getByText('Leave summary')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Connect the clock-in group' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Connect the leave group' })).toBeInTheDocument();
    expect(screen.getByText(/nothing is sent on a day nobody is away/i)).toBeInTheDocument();
  });

  it('lets an administrator add the bot token from the screen', async () => {
    /*
     * The point of keeping the token here rather than in the server's environment: adding a
     * bot needed shell access to a host and a restart, which put a feature nobody in the
     * organisation could switch on behind whoever owned the deployment.
     */
    await openReminders('ADMIN', {
      enabled: true,
      clockInReminderMinutes: 30,
      clockOutReminderMinutes: 30,
      telegramConfigured: false,
      telegramBotUsername: null,
      telegramTokenManaged: false,
    });

    expect(await screen.findByLabelText(/bot token/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /save token/i })).toBeInTheDocument();
  });

  it('keeps the token away from HR, who owns the timings but not the credential', async () => {
    /*
     * The split this tab enforces. The waits are a judgement about the working day and
     * belong to HR; the token can send as the bot to every employee who has connected a
     * chat, which makes it a credential and an administrator's.
     *
     * HR is still told why nothing is sending, and who to ask -- the alternative leaves them
     * looking at reminders that are switched on and silent with no explanation.
     */
    await openReminders('HR', {
      enabled: true,
      clockInReminderMinutes: 30,
      clockOutReminderMinutes: 30,
      telegramConfigured: false,
      telegramBotUsername: null,
      telegramTokenManaged: false,
    });

    expect(
      await screen.findByText(/only an administrator can add the bot token/i),
    ).toBeInTheDocument();
    expect(screen.queryByLabelText(/bot token/i)).not.toBeInTheDocument();
    // The part that is theirs is still editable.
    expect(screen.getByLabelText(/chase a missing clock-in after/i)).toBeEnabled();
  });

  it('names the bot employees will be connecting to, and never shows the token', async () => {
    // No endpoint returns the token, so there is nothing to display and an input pre-filled
    // with dots would suggest the value could be recovered. What matters is which bot it is.
    await openReminders('ADMIN');

    expect(await screen.findByText(/@blinto_hrms_bot/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /replace token/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^remove$/i })).toBeInTheDocument();
    expect(screen.queryByLabelText(/bot token/i)).not.toBeInTheDocument();
  });

  it('lets an administrator connect the group clock-ins are posted to', async () => {
    /*
     * A bot is only ever told which chat it is in by somebody messaging it there, so the
     * group has to identify itself -- and the screen has to offer both ways through, because
     * Telegram's add-to-group link does not re-add a bot that is already a member.
     */
    const open = vi.fn();
    vi.stubGlobal('open', open);
    const user = userEvent.setup();
    await openReminders('ADMIN');

    await user.click(await screen.findByRole('button', { name: /connect the clock-in group/i }));

    expect(open).toHaveBeenCalledWith(
      'https://t.me/blinto_hrms_bot?startgroup=grouptoken',
      '_blank',
      'noopener,noreferrer',
    );
    expect(await screen.findByText(/if the bot is already in the group/i)).toBeInTheDocument();

    /*
     * The command is one unbroken thirty-nine-character token, and jsdom performs no layout,
     * so this asserts the mechanism rather than the pixels: the class that lets it break.
     *
     * Inline and unbreakable, it ran off the side of a phone and dragged the panel's width
     * with it -- the kind of overflow that is invisible on the desktop it was written on.
     */
    const command = screen.getByText('/start grouptoken');

    expect(command.className).toMatch(/break-all/);
    expect(command.className).toMatch(/select-all/);
  });

  it('names the connected group and promises not to post lateness in it', async () => {
    // The line the feature must not cross, stated where an administrator decides to turn it
    // on: lateness stays with HR and on the person's own card.
    await openReminders('ADMIN', {
      enabled: true,
      clockInReminderMinutes: 30,
      clockOutReminderMinutes: 30,
      telegramConfigured: true,
      telegramBotUsername: 'blinto_hrms_bot',
      telegramTokenManaged: true,
      clockAlertsEnabled: true,
      telegramGroupTitle: 'Blinto Attendance',
    });

    expect(await screen.findByText(/posted to Blinto Attendance/i)).toBeInTheDocument();
    expect(screen.getByText(/never how late anybody was/i)).toBeInTheDocument();
  });

  it('switches the announcements separately from the reminders', async () => {
    // Different things to an employee: a reminder tells you about your own day, an
    // announcement tells the office you arrived. One switch for both would mean turning off
    // the nudges silently stopped the attendance feed.
    await openReminders('HR');

    expect(
      await screen.findByRole('button', { name: /turn announcements off/i }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /turn reminders off/i })).toBeInTheDocument();
  });

  it('keeps the group out of HR\u2019s hands, as with the token', async () => {
    await openReminders('HR');

    expect(await screen.findByText(/group feed/i)).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /connect the clock-in group/i }),
    ).not.toBeInTheDocument();
  });

  it('does not offer to remove a token that lives in the server environment', async () => {
    // Not an administrator's to delete from a browser, and a button that silently did
    // nothing would be worse than its absence.
    await openReminders('ADMIN', {
      enabled: true,
      clockInReminderMinutes: 30,
      clockOutReminderMinutes: 30,
      telegramConfigured: true,
      telegramBotUsername: 'blinto_hrms_bot',
      telegramTokenManaged: false,
    });

    expect(await screen.findByRole('button', { name: /replace token/i })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^remove$/i })).not.toBeInTheDocument();
    expect(screen.getByText(/comes from the server/i)).toBeInTheDocument();
  });

  it('lets an employee read when reminders go out but not change them', async () => {
    // The rule governs them, so the page states it. What an employee does not get is the
    // controls -- and it says who does, rather than showing an empty tab.
    const user = userEvent.setup();
    renderSettings('EMPLOYEE');

    await user.click(await screen.findByRole('tab', { name: /^reminders$/i }));

    expect(
      await screen.findByText(/only hr and administrators can change when reminders go out/i),
    ).toBeInTheDocument();
    expect(screen.getByLabelText(/chase a missing clock-in after/i)).toBeDisabled();
  });

  it('tells an employee who may change the rules instead of hiding them', async () => {
    const user = userEvent.setup();
    renderSettings('EMPLOYEE');

    // The allocations govern them, so they are readable...
    expect(
      await screen.findByText(/only hr and administrators can add a leave type/i),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /add leave type/i })).not.toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: /shift & working days/i }));
    expect(
      await screen.findByText(/only hr and administrators can change the shift/i),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /change shift/i })).not.toBeInTheDocument();
  });

  it('reserves the organisation section for whoever holds the capability', async () => {
    const user = userEvent.setup();
    renderSettings('HR');

    await user.click(await screen.findByRole('tab', { name: /organisation/i }));

    // HR may read the timezone but not change it, matching the server's `config:settings`.
    expect(await screen.findByText(/only somebody who may edit/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/timezone/i)).toBeDisabled();
  });

  it('unlocks the organisation details for an HR user granted the capability', async () => {
    // The point of per-person permissions: the role is where somebody starts, not what
    // decides the screen. Granted `config:settings`, HR edits the details -- and only those,
    // since the structure is a separate switch they were not given.
    const user = userEvent.setup();
    const hr = buildUser('HR');
    mockApi({
      user: { ...hr, permissions: [...hr.permissions, 'config:settings'] },
      routes: SETTINGS_ROUTES,
    });
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/settings']}>
          <SessionProvider>
            <App />
          </SessionProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    await user.click(await screen.findByRole('tab', { name: /organisation/i }));

    expect(await screen.findByLabelText(/timezone/i)).toBeEnabled();
    expect(screen.queryByText(/only somebody who may edit/i)).not.toBeInTheDocument();
  });
  describe('integrations', () => {
    const KEY: ApiKey = {
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      name: 'Performance System',
      prefix: 'hrms_ak_Ab3dE9fG',
      permissions: ['attendance:read:any', 'leave:read:any'],
      createdBy: null,
      createdAt: '2026-09-19T04:00:00.000Z',
      lastUsedAt: null,
      expiresAt: null,
      revokedAt: null,
    };

    it('shows an administrator the keys and what each may read', async () => {
      const user = userEvent.setup();
      renderSettings('ADMIN', { ...SETTINGS_ROUTES, '/api-keys': [KEY] });

      await user.click(await screen.findByRole('tab', { name: /integrations/i }));

      expect(await screen.findByText('Performance System')).toBeInTheDocument();
      // The prefix is what identifies a key; the secret is never on the list.
      expect(screen.getByText(/hrms_ak_Ab3dE9fG/)).toBeInTheDocument();
      expect(screen.getByText(/attendance history and scores/i)).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /^revoke$/i })).toBeInTheDocument();
    });

    it('offers only the read-only capabilities the administrator holds when creating one', async () => {
      const user = userEvent.setup();
      renderSettings('ADMIN', { ...SETTINGS_ROUTES, '/api-keys': [] });

      await user.click(await screen.findByRole('tab', { name: /integrations/i }));
      await user.click(await screen.findByRole('button', { name: /create key/i }));

      const dialog = await screen.findByRole('dialog');
      expect(
        within(dialog).getByRole('switch', { name: /leave requests, balances/i }),
      ).toBeEnabled();
      // Nothing that writes is on offer at all: the list is the read-only allowlist.
      expect(within(dialog).queryByRole('switch', { name: /approve/i })).not.toBeInTheDocument();
      // Until a name and a capability are chosen there is nothing to create.
      expect(within(dialog).getByRole('button', { name: /create key/i })).toBeDisabled();
    });

    it('hides the tab from somebody who cannot manage keys', async () => {
      renderSettings('HR');

      expect(await screen.findByRole('tab', { name: /leave types/i })).toBeInTheDocument();
      expect(screen.queryByRole('tab', { name: /integrations/i })).not.toBeInTheDocument();
    });
  });

  describe('the team group', () => {
    const CONNECTED = {
      enabled: true,
      clockInReminderMinutes: 30,
      clockOutReminderMinutes: 30,
      telegramConfigured: true,
      telegramBotUsername: 'blinto_hrms_bot',
      telegramTokenManaged: true,
      clockAlertsEnabled: true,
      telegramGroupTitle: null,
      telegramLeaveGroupTitle: null,
      telegramAnnouncementGroupTitle: null,
      telegramTeamGroupTitle: 'Blinto Team',
    };
    const READY = {
      botConfigured: true,
      groupTitle: 'Blinto Team',
      botIsMember: true,
      botIsAdmin: true,
      canInviteUsers: true,
      ready: true,
      problem: null,
    };

    it('says what to fix while the bot cannot invite, and offers no invites', async () => {
      await openReminders('ADMIN', CONNECTED, {
        '/configuration/telegram-team-group/health': {
          ...READY,
          botIsAdmin: false,
          canInviteUsers: false,
          ready: false,
          problem:
            'Make the bot an administrator of the group, with “Invite users via link” turned on.',
        },
      });

      expect(
        await screen.findByText(/Not ready: Make the bot an administrator/),
      ).toBeInTheDocument();
      expect(
        screen.getByRole('button', { name: /invite everyone not in the group/i }),
      ).toBeDisabled();
    });

    it('invites everybody outside the group once the bot is ready', async () => {
      const user = userEvent.setup();
      await openReminders('ADMIN', CONNECTED, {
        '/configuration/telegram-team-group/health': READY,
        '/configuration/telegram-team-group/invite-pending': {
          invited: 3,
          alreadyMembers: 2,
          failed: 0,
        },
      });

      expect(await screen.findByText(/Ready\. The bot is an administrator/)).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: /invite everyone not in the group/i }));

      expect(await screen.findByText(/3 invited, 2 already in the group/)).toBeInTheDocument();
      expect(
        vi
          .mocked(fetch)
          .mock.calls.some(
            ([url, init]) =>
              requestedUrl(url).endsWith('/configuration/telegram-team-group/invite-pending') &&
              init?.method === 'POST',
          ),
      ).toBe(true);
    });

    it('connects the team group by chat id', async () => {
      const user = userEvent.setup();
      await openReminders('ADMIN');

      await user.type(
        await screen.findByLabelText(/or connect the team group by chat id/i),
        '-1009876543210',
      );
      await user.click(screen.getByRole('button', { name: /save team group chat id/i }));

      await waitFor(() => {
        const call = vi
          .mocked(fetch)
          .mock.calls.find(
            ([url, init]) =>
              requestedUrl(url).endsWith('/configuration/telegram-team-group') &&
              init?.method === 'PUT',
          );

        expect(call?.[1]).toMatchObject({ body: JSON.stringify({ chatId: '-1009876543210' }) });
      });
    });

    it('shows HR the team group without the controls', async () => {
      await openReminders('HR', CONNECTED);

      expect(
        await screen.findByText(/sent a personal link to join Blinto Team/),
      ).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /team group/i })).not.toBeInTheDocument();
    });
  });

  describe('the welcome messages', () => {
    /** A whole line of a preview, which is split into runs of text. */
    function previewLines(text: string): HTMLElement[] {
      return screen.queryAllByText(
        (_, element) => element?.tagName === 'P' && (element.textContent ?? '').includes(text),
      );
    }

    it('starts from the default, previewed for an example employee', async () => {
      await openReminders('ADMIN');

      const editor = await screen.findByRole('textbox', { name: 'Welcome in the team group' });
      expect(editor).toHaveValue(DEFAULT_GROUP_WELCOME);
      expect(previewLines('Joining Blinto as Software Engineer in Engineering')).not.toHaveLength(
        0,
      );
      expect(screen.getByRole('button', { name: 'Save welcome messages' })).toBeDisabled();
    });

    it('previews an edit as it is typed, and saves both messages', async () => {
      const user = userEvent.setup();
      await openReminders('ADMIN');

      const editor = await screen.findByRole('textbox', { name: 'Welcome in the team group' });
      await user.clear(editor);
      await user.type(editor, 'Say hi to {{name}, our new {{designation}!');

      await waitFor(() => {
        expect(
          previewLines('Say hi to Imran Hossain, our new Software Engineer!'),
        ).not.toHaveLength(0);
      });
      await user.click(screen.getByRole('button', { name: 'Save welcome messages' }));

      await waitFor(() => {
        const call = vi
          .mocked(fetch)
          .mock.calls.find(
            ([url, init]) =>
              requestedUrl(url).endsWith('/telegram-team-group/welcome-messages') &&
              init?.method === 'PUT',
          );

        expect(call?.[1]).toMatchObject({
          body: JSON.stringify({
            groupTemplate: 'Say hi to {name}, our new {designation}!',
            directTemplate: DEFAULT_DIRECT_WELCOME,
          }),
        });
      });
    });

    it('refuses a placeholder that does not exist before anything is sent', async () => {
      const user = userEvent.setup();
      await openReminders('ADMIN');

      const editor = await screen.findByRole('textbox', { name: 'Note to the new joiner' });
      await user.clear(editor);
      await user.type(editor, 'Hello {{fullname}');

      expect(await screen.findByText(/\{fullname\} is not a placeholder/)).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Save welcome messages' })).toBeDisabled();
    });

    it('leaves out the manager line for somebody without one', async () => {
      const user = userEvent.setup();
      await openReminders('ADMIN');

      await screen.findByRole('textbox', { name: 'Welcome in the team group' });
      expect(previewLines('Working with Tanvir Ahmed')).not.toHaveLength(0);

      await user.click(screen.getByLabelText('Preview somebody without a manager'));

      expect(previewLines('Working with')).toHaveLength(0);
    });

    it('is not offered to HR', async () => {
      await openReminders('HR');

      expect((await screen.findAllByText(/team group/i)).length).toBeGreaterThan(0);
      expect(screen.queryByText('Welcome messages')).not.toBeInTheDocument();
    });
  });

  describe('the announcement group', () => {
    it('connects a group by chat id, sending the id to the server and never a token', async () => {
      const user = userEvent.setup();
      await openReminders('ADMIN');

      await user.type(await screen.findByLabelText(/or connect by chat id/i), '  -1001234567890 ');
      await user.click(screen.getByRole('button', { name: /save chat id/i }));

      const call = vi
        .mocked(fetch)
        .mock.calls.find(
          ([url, init]) =>
            requestedUrl(url).endsWith('/configuration/telegram-announcement-group') &&
            init?.method === 'PUT',
        );

      expect(call?.[1]).toMatchObject({ body: JSON.stringify({ chatId: '-1001234567890' }) });
    });

    it('offers a test message once a group is connected, and posts it', async () => {
      const user = userEvent.setup();
      await openReminders('ADMIN', {
        enabled: true,
        clockInReminderMinutes: 30,
        clockOutReminderMinutes: 30,
        telegramConfigured: true,
        telegramBotUsername: 'blinto_hrms_bot',
        telegramTokenManaged: true,
        clockAlertsEnabled: true,
        telegramGroupTitle: null,
        telegramLeaveGroupTitle: null,
        telegramAnnouncementGroupTitle: 'Blinto News',
      });

      expect(await screen.findByText(/posted to Blinto News/i)).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: /send test message/i }));

      expect(
        vi
          .mocked(fetch)
          .mock.calls.some(
            ([url, init]) =>
              requestedUrl(url).endsWith('/configuration/telegram-announcement-group/test') &&
              init?.method === 'POST',
          ),
      ).toBe(true);
    });

    it('shows HR where announcements go, without the controls to change it', async () => {
      await openReminders('HR');

      expect(await screen.findByText('Announcements & events')).toBeInTheDocument();
      expect(screen.queryByLabelText(/or connect by chat id/i)).not.toBeInTheDocument();
      expect(
        screen.queryByRole('button', { name: /connect the announcement group/i }),
      ).not.toBeInTheDocument();
    });
  });
});
