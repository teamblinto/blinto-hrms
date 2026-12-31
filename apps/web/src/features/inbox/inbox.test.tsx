import type { NotificationItem, NotificationsResponse } from '@repo/types';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { makeUser, renderWithApp, stubApi } from '@/lib/test-utils';

import AnnouncementDialog from './announcement-dialog';
import InboxPage from './inbox-page';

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
    item({ key: 'm:1', icon: 'calendar', title: 'Leave request approved', when: 'Nov 28, 2026' }),
    item({
      key: 'clock:1',
      kind: 'action',
      title: 'You have not clocked in',
      cta: 'Go to dashboard',
    }),
    item({
      key: 'post:p1',
      icon: 'horn',
      title: 'Office closed',
      when: 'Dec 1, 2026',
      href: '',
      canDelete: true,
    }),
    item({ key: 'ev:1', icon: 'event', title: 'Town hall', when: 'Upcoming', read: true }),
  ],
  unread: 3,
  actionCount: 1,
};

afterEach(() => {
  vi.unstubAllGlobals();
});

const sent = (fetchMock: ReturnType<typeof stubApi>) =>
  fetchMock.mock.calls
    .filter((c) => (c[1] as RequestInit | undefined)?.method === 'POST')
    .map((c) => JSON.parse((c[1] as RequestInit).body as string) as unknown);
const titles = () => screen.getAllByRole('article').map((a) => a.querySelector('b')?.textContent);

describe('Inbox (inbox.js)', () => {
  const open = (user = makeUser()) => {
    const fetchMock = stubApi({
      '/notifications': feed,
      '/notifications/read': { ok: true },
      '/announcements/p1': { ok: true },
    });
    renderWithApp(<InboxPage />, { path: '/inbox', user });
    return fetchMock;
  };

  it('lists unread messages newest first, and read ones on their own tab', async () => {
    open();
    expect(await screen.findByText('You have not clocked in')).toBeInTheDocument();
    expect(titles()).toEqual([
      'You have not clocked in',
      'Office closed',
      'Leave request approved',
    ]);
    expect(screen.queryByRole('link', { name: 'Office closed' })).toBeNull(); // nothing to open
    expect(screen.getByText('Leave, Nov 28, 2026')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Read 1' }));
    expect(titles()).toEqual(['Town hall']);
    expect(screen.queryByRole('button', { name: 'Mark all as read' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'New announcement' })).toBeNull();
  });

  it('filters by type and says when nothing is left', async () => {
    open();
    await screen.findByText('You have not clocked in');
    await userEvent.click(screen.getByRole('button', { name: /^Message type/ }));
    await userEvent.click(screen.getByRole('option', { name: 'Team' }));
    expect(screen.getByText('You are up to date')).toBeInTheDocument();
    expect(screen.getByText('Nothing under Team.')).toBeInTheDocument();
  });

  it('marks one or all as read, and back to unread', async () => {
    const fetchMock = open();
    const first = (await screen.findByText('Leave request approved')).closest('article')!;
    await userEvent.click(within(first).getByRole('button', { name: 'Mark as read' }));
    await userEvent.click(screen.getByRole('button', { name: 'Mark all as read' }));
    await userEvent.click(screen.getByRole('button', { name: /^Read/ }));
    const read = screen.getByText('Town hall').closest('article')!;
    await userEvent.click(within(read).getByRole('button', { name: 'Mark as unread' }));
    expect(sent(fetchMock)[0]).toEqual({ keys: ['m:1'], read: true });
    expect(sent(fetchMock).at(-1)).toEqual({ keys: ['ev:1'], read: false });
  });

  it('opening a message marks it read', async () => {
    const fetchMock = open();
    await userEvent.click(await screen.findByRole('link', { name: 'Go to dashboard' }));
    await waitFor(() => {
      expect(sent(fetchMock)).toEqual([{ keys: ['clock:1'], read: true }]);
    });
  });

  it('HR can delete an announcement after a confirm', async () => {
    const fetchMock = open(makeUser({ role: 'HR' }));
    expect(await screen.findByRole('link', { name: 'New announcement' })).toHaveAttribute(
      'href',
      '/inbox?d=broadcast',
    );
    await userEvent.click(await screen.findByRole('button', { name: 'Delete' }));
    await userEvent.click(screen.getByRole('button', { name: 'Delete announcement' }));
    expect(await screen.findByText('Announcement deleted')).toBeInTheDocument();
    expect(fetchMock.mock.calls.some((c) => (c[1] as RequestInit).method === 'DELETE')).toBe(true);
  });
});

describe('Broadcast announcement (screens.js)', () => {
  it('asks for a title and text, then sends to one department', async () => {
    const fetchMock = stubApi({
      '/departments': [{ id: 'd1', name: 'Design', memberCount: 2, lead: null }],
      '/announcements': { ok: true },
    });
    const onClose = vi.fn();
    renderWithApp(
      <AnnouncementDialog d="broadcast" params={new URLSearchParams()} onClose={onClose} />,
      { user: makeUser({ role: 'HR' }), path: '/inbox?d=broadcast' },
    );
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Broadcast' }));
    expect(screen.getByLabelText('Content')).toHaveAccessibleDescription('This field is required.');
    await user.type(screen.getByLabelText('Announcement title'), 'Office closed');
    await user.type(screen.getByLabelText('Content'), 'On Friday.');
    await user.click(screen.getByRole('button', { name: /^Target audience/ }));
    await user.click(await screen.findByRole('option', { name: 'Design' }));
    await user.click(screen.getByRole('button', { name: 'Broadcast' }));
    expect(await screen.findByText('Announcement sent')).toBeInTheDocument();
    expect(sent(fetchMock)).toEqual([
      {
        title: 'Office closed',
        text: 'On Friday.',
        category: 'GENERAL',
        departmentId: 'd1',
        publishOn: null,
        publishAt: null,
      },
    ]);
    expect(onClose).toHaveBeenCalled();
  });
});
