import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { App } from '@/app/app';
import { SessionProvider } from '@/features/auth/session-provider';
import { buildUser, mockApi } from '@/test/api-mock';

interface Overrides {
  linked?: boolean;
  telegramUsername?: string | null;
  reminders?: Record<string, unknown>;
  /**
   * What the status endpoint answers.
   *
   * The mock matches on path alone, so one entry serves both the POST that mints a link and
   * the GET that watches for the chat -- which is exactly the pair a test of the automatic
   * connection needs to control.
   */
  link?: Record<string, unknown>;
}

function renderProfile({
  linked = false,
  telegramUsername = null,
  reminders,
  link,
}: Overrides = {}): void {
  const user = buildUser('EMPLOYEE', { telegramLinked: linked, telegramUsername });

  mockApi({
    user,
    routes: {
      '/users/me': user,
      '/integrations/telegram/link': link ?? {
        url: 'https://t.me/blinto_hrms_bot?start=abc123',
        expiresAt: '2026-09-03T10:15:00.000Z',
      },
      ...(reminders ? { '/configuration/reminders': reminders } : {}),
    },
  });

  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });

  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/profile']}>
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

describe('connecting Telegram for shift reminders', () => {
  it('says what will actually be sent before asking anybody to connect', async () => {
    /*
     * This asks somebody to point a messaging app at their employer. "Connect Telegram" on
     * its own does not say whether that means four messages a day or forty, or whether it
     * will happen on a Saturday -- and the answer is the difference between a feature people
     * keep and one they mute after the first weekend.
     */
    renderProfile();

    expect(await screen.findByRole('heading', { name: /shift reminders/i })).toBeInTheDocument();
    expect(
      screen.getByText(/when your shift starts, so you remember to clock in/i),
    ).toBeInTheDocument();
    // The waits are a setting, so the copy states the numbers actually in force rather than
    // a hard-coded thirty that would quietly stop being true.
    // Awaited: the settings arrive after the section first paints, and until they do the
    // copy says "a while later" rather than inventing a number.
    expect(
      await screen.findByText(/still have not clocked in 30 minutes later/i),
    ).toBeInTheDocument();
    // The exclusions matter as much as the list.
    expect(
      screen.getByText(
        /nothing on your days off, on holidays, or while you are on approved leave/i,
      ),
    ).toBeInTheDocument();
  });

  it('opens the bot and then watches, rather than claiming to have connected', async () => {
    /*
     * The application cannot reach a Telegram account it has never been messaged from --
     * that is Telegram's design, not a limitation here -- so connecting is a two-step
     * exchange and the screen has to be honest about it. What it must not do is make the
     * person confirm their own action: it watches for the chat instead.
     */
    const open = vi.fn();
    vi.stubGlobal('open', open);
    const user = userEvent.setup();
    renderProfile();

    await user.click(await screen.findByRole('button', { name: /connect telegram/i }));

    expect(open).toHaveBeenCalledWith(
      'https://t.me/blinto_hrms_bot?start=abc123',
      '_blank',
      'noopener,noreferrer',
    );
    expect(await screen.findByRole('status')).toHaveTextContent(/press start in telegram/i);
    expect(await screen.findByRole('status')).toHaveTextContent(/connects on its own/i);
    // The button somebody used to have to press to confirm what they had just done.
    expect(screen.queryByRole('button', { name: /i have pressed start/i })).not.toBeInTheDocument();
  });

  it('connects on its own the moment the bot reports the chat', async () => {
    /*
     * The whole point of the watch.
     *
     * The status endpoint is the only way the browser can learn that Start was pressed --
     * Telegram tells the bot, not the page -- so the poll flipping to connected has to be
     * what moves the card, with nothing for anybody to press.
     */
    const open = vi.fn();
    vi.stubGlobal('open', open);
    const user = userEvent.setup();

    // Answers "connected" as soon as it is asked, which is the state a moment after Start.
    renderProfile({ link: { linked: true, username: 'imran_h' } });

    await user.click(await screen.findByRole('button', { name: /connect telegram/i }));

    // `/users/me` still reports the unconnected fixture, so this can only have come from the
    // status poll -- which is the assertion worth making.
    expect(await screen.findByText(/telegram connected/i)).toBeInTheDocument();
  });

  it('shows the connected account, and the way out of it', async () => {
    renderProfile({ linked: true, telegramUsername: 'imran_h' });

    expect(await screen.findByText(/@imran_h/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^disconnect$/i })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /connect telegram/i })).not.toBeInTheDocument();
    // Disconnecting from the chat has to be offered too: somebody who wants the messages to
    // stop is holding their phone, not this screen.
    expect(screen.getByText(/\/stop/)).toBeInTheDocument();
  });

  it('says when the server has no bot, instead of offering a button that fails', async () => {
    // Whether a bot exists is a property of the deployment, and nobody on this screen can do
    // anything about it -- so the reason is stated rather than discovered by pressing.
    renderProfile({
      reminders: {
        enabled: true,
        clockInReminderMinutes: 30,
        clockOutReminderMinutes: 30,
        telegramConfigured: false,
      },
    });

    expect(
      await screen.findByText(/telegram is not set up on this server yet/i),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /connect telegram/i })).toBeDisabled();
  });

  it('warns that connecting will do nothing while reminders are switched off', async () => {
    renderProfile({
      reminders: {
        enabled: false,
        clockInReminderMinutes: 30,
        clockOutReminderMinutes: 30,
        telegramConfigured: true,
      },
    });

    expect(
      await screen.findByText(/reminders are switched off for the whole organisation/i),
    ).toBeInTheDocument();
  });
});
