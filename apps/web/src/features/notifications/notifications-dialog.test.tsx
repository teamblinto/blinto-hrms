import type { NotificationItem, NotificationsResponse } from '@repo/types';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { renderWithApp, stubApi } from '@/lib/test-utils';

import NotificationsDialog from './notifications-dialog';

const item = (over: Partial<NotificationItem>): NotificationItem => ({
  key: 'k',
  kind: 'info',
  icon: 'clock',
  title: 'T',
  text: 'X',
  when: 'Today',
  href: '/dashboard',
  cta: null,
  read: false,
  ...over,
});

const feed: NotificationsResponse = {
  items: [
    item({
      key: 'clock:2026-12-02',
      kind: 'action',
      title: 'You have not clocked in',
      text: 'Clock in by 8:30 AM to be on time.',
      cta: 'Go to dashboard',
    }),
    item({ key: 'in:ana:2026-12-02', title: 'Ana Rahman clocked in', text: 'Design' }),
    item({
      key: 'ev:e1',
      icon: 'event',
      title: 'Town hall',
      when: 'Upcoming',
      read: true,
      href: '/calendar?d=details&id=e1',
    }),
  ],
  unread: 2,
  actionCount: 1,
};

afterEach(() => {
  vi.unstubAllGlobals();
});

const posted = (fetchMock: ReturnType<typeof stubApi>) =>
  fetchMock.mock.calls
    .filter((c) => (c[1] as RequestInit | undefined)?.method === 'POST')
    .map((c) => JSON.parse((c[1] as RequestInit).body as string) as { keys: string[] });

describe('NotificationsDialog', () => {
  const open = () => {
    const fetchMock = stubApi({ '/notifications': feed, '/notifications/read': { ok: true } });
    renderWithApp(
      <NotificationsDialog d="notes" params={new URLSearchParams()} onClose={vi.fn()} />,
      {
        path: '/dashboard?d=notes',
      },
    );
    return fetchMock;
  };

  it('lists items with read state, the action count and tabs', async () => {
    open();
    expect(await screen.findByRole('dialog', { name: 'Notifications' })).toBeInTheDocument();
    expect(await screen.findByText('You have not clocked in')).toBeInTheDocument();
    expect(screen.getByText('Town hall').closest('article')).toHaveClass('read');
    expect(screen.getByRole('button', { name: 'Action 1' })).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Action 1' }));
    expect(screen.queryByText('Town hall')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Go to dashboard' })).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Information' }));
    expect(screen.queryByText('You have not clocked in')).not.toBeInTheDocument();
    expect(screen.getByText('Ana Rahman clocked in')).toBeInTheDocument();
  });

  it('marks one item read when it is opened', async () => {
    const fetchMock = open();
    await userEvent.click(await screen.findByRole('link', { name: 'Ana Rahman clocked in' }));
    await waitFor(() => {
      expect(posted(fetchMock)).toEqual([{ keys: ['in:ana:2026-12-02'] }]);
    });
  });

  it('marks every current item read', async () => {
    const fetchMock = open();
    await screen.findByText('Town hall');
    await userEvent.click(screen.getByRole('button', { name: 'Mark all as read' }));

    expect(posted(fetchMock)).toEqual([
      { keys: ['clock:2026-12-02', 'in:ana:2026-12-02', 'ev:e1'] },
    ]);
  });

  it('updates the shared cache at once, so the bell dot follows', async () => {
    let release: () => void = () => undefined;
    stubApi({ '/notifications': feed });
    const fetchMock = vi.mocked(fetch);
    const answer = fetchMock.getMockImplementation()!;
    fetchMock.mockImplementation((input, init) =>
      init?.method === 'POST'
        ? new Promise((resolve) => {
            release = () => {
              resolve(new Response('{"ok":true}'));
            };
          })
        : answer(input, init),
    );
    renderWithApp(
      <NotificationsDialog d="notes" params={new URLSearchParams()} onClose={vi.fn()} />,
    );
    await screen.findByText('Town hall');
    await userEvent.click(screen.getByRole('button', { name: 'Mark all as read' }));

    // The POST is still in flight: the panel already shows everything read.
    expect(screen.getByText('Ana Rahman clocked in').closest('article')).toHaveClass('read');
    release();
  });

  it('lists newest first with Today and Upcoming on top, ties in server order', async () => {
    stubApi({
      '/notifications': {
        items: [
          item({ key: 'a', title: 'Older', when: 'Nov 28, 2026' }),
          item({ key: 'b', title: 'Event one', when: 'Upcoming' }),
          item({ key: 'c', title: 'Newer', when: 'Dec 1, 2026' }),
          item({ key: 'd', title: 'Clocked in', when: 'Today' }),
          item({ key: 'e', title: 'Event two', when: 'Upcoming' }),
        ],
        unread: 5,
        actionCount: 0,
      },
    });
    renderWithApp(
      <NotificationsDialog d="notes" params={new URLSearchParams()} onClose={vi.fn()} />,
    );
    await screen.findByText('Older');
    expect([...document.querySelectorAll('.nlist b')].map((b) => b.textContent)).toEqual([
      'Event one',
      'Clocked in',
      'Event two',
      'Newer',
      'Older',
    ]);
  });

  it('says when there is nothing', async () => {
    stubApi({ '/notifications': { items: [], unread: 0, actionCount: 0 } });
    renderWithApp(
      <NotificationsDialog d="notes" params={new URLSearchParams()} onClose={vi.fn()} />,
    );
    expect(await screen.findByText('No notifications')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Action' })).toBeInTheDocument();
  });
});
