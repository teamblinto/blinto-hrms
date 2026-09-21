import type { Notification, PersonSummary } from '@repo/types';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { App } from '@/app/app';
import { SessionProvider } from '@/features/auth/session-provider';
import { buildLeaveRequest, buildUser, mockApi } from '@/test/api-mock';

function actor(overrides: Partial<PersonSummary> = {}): PersonSummary {
  return {
    id: '55555555-5555-4555-8555-555555555555',
    employeeId: 'EMP-0003',
    employeeCode: 'BLT-0003',
    firstName: 'Rafsan',
    lastName: 'Zahid',
    fullName: 'Rafsan Zahid',
    designation: 'Backend Developer',
    department: 'Engineering',
    avatarUrl: null,
    ...overrides,
  };
}

function notification(overrides: Partial<Notification> = {}): Notification {
  return {
    id: 'n1',
    category: 'ATTENDANCE',
    type: 'ARRIVED_LATE',
    title: 'Rafsan Zahid arrived late',
    body: 'Clocked in at 9:10 am',
    entityType: null,
    entityId: null,
    actor: actor(),
    seenAt: null,
    readAt: null,
    createdAt: new Date().toISOString(),
    ...overrides,
  };
}

const COUNTS = {
  unseen: 1,
  unread: 1,
  byCategory: { ATTENDANCE: 1, LEAVE: 0, ANNOUNCEMENT: 0, CALENDAR: 0, WORKFORCE: 0 },
};

/** Opens the bell and hands back the panel. */
async function openPanel(
  items: Notification[],
  extraRoutes: Record<string, unknown> = {},
  user = buildUser('HR'),
): Promise<HTMLElement> {
  const actions = userEvent.setup();
  mockApi({
    user,
    routes: {
      '/notifications/counts': COUNTS,
      '/notifications': items,
      '/notifications/read': {},
      '/notifications/seen': {},
      ...extraRoutes,
    },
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

  await actions.click(await screen.findByRole('button', { name: /notifications/i }));

  return screen.findByRole('dialog', { name: 'Notifications' });
}

/**
 * The one row in the panel.
 *
 * Found by its text rather than by its accessible name: the row is a button whose name is the
 * whole subtree run together -- title, time and body -- so matching on it would be asserting
 * the name-computation rules rather than anything about this component.
 */
function rowIn(panel: HTMLElement, text: string | RegExp): HTMLElement {
  const row = within(panel).getByText(text).closest('button');

  if (!row) {
    throw new Error('the matched text is not inside a notification row');
  }

  return row;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('where a leave notification leads', () => {
  const REQUEST_ID = 'aaaaaaaa-1111-4aaa-8aaa-aaaaaaaaaaaa';

  function aboutLeave(title: string): Notification {
    return notification({
      category: 'LEAVE',
      type: 'LEAVE_REQUESTED',
      title,
      body: '25 Sept',
      entityType: 'leave_request',
      entityId: REQUEST_ID,
    });
  }

  it('lands HR on the request itself, under Employee Leaves', async () => {
    /*
     * "Rafi requested leave" was a bell that dropped the reader on a section front page and
     * left them to find the request. It is about one request; the click opens that one.
     */
    const user = userEvent.setup();
    const panel = await openPanel(
      [aboutLeave('Imran Hossain requested 1 day of Casual Leave')],
      {
        [`/leave/requests/${REQUEST_ID}`]: buildLeaveRequest(),
        '/leave/requests': { items: [], total: 0, page: 1, pageSize: 20, totalPages: 1 },
        '/users': { items: [], total: 0, page: 1, pageSize: 100, totalPages: 1 },
      },
      // Somebody other than the request's owner, or it would rightly be "my" request.
      buildUser('HR', { id: '99999999-9999-4999-8999-999999999999' }),
    );

    await user.click(rowIn(panel, /requested 1 day/));

    expect(await screen.findByRole('heading', { name: 'Employee Leaves' })).toBeInTheDocument();
    expect(await screen.findByRole('dialog')).toHaveTextContent('Imran Hossain');
  });

  it('lands the employee on their own request, under My Leaves', async () => {
    const me = buildUser('EMPLOYEE', { id: buildLeaveRequest().employee.id });
    const user = userEvent.setup();
    const panel = await openPanel(
      [aboutLeave('Your Casual Leave request was approved')],
      {
        [`/leave/requests/${REQUEST_ID}`]: buildLeaveRequest(),
        '/leave/requests': { items: [], total: 0, page: 1, pageSize: 20, totalPages: 1 },
      },
      me,
    );

    await user.click(rowIn(panel, /was approved/));

    expect(await screen.findByRole('heading', { name: /request history/i })).toBeInTheDocument();
    expect(await screen.findByRole('dialog')).toHaveTextContent('Leave Request');
  });
});

describe('the notification panel', () => {
  it('shows the person a notification is about, by photo when they have one', async () => {
    const panel = await openPanel([
      notification({ actor: actor({ avatarUrl: 'https://cdn.example.test/rafsan.jpg' }) }),
    ]);

    // Queried through the DOM rather than by role: the avatar is deliberately `aria-hidden`,
    // because the person's name is already in the title a screen reader reads out, and
    // announcing "image, Rafsan Zahid" before it would be saying them twice.
    const photo = panel.querySelector('img');

    expect(photo).toHaveAttribute('src', 'https://cdn.example.test/rafsan.jpg');
    expect(photo).toHaveAttribute('alt', 'Rafsan Zahid');
  });

  it('falls back to initials when they have no photo, rather than to nothing', async () => {
    const panel = await openPanel([notification()]);

    // Without this a row for somebody with no photograph would open with an empty square,
    // which reads as an image that failed to load.
    expect(within(panel).getByText('RZ')).toBeInTheDocument();
    expect(panel.querySelector('img')).toBeNull();
  });

  it('keeps the whole sentence readable while setting the name apart', async () => {
    const panel = await openPanel([notification()]);
    const row = rowIn(panel, 'Rafsan Zahid');

    // The name is lifted into its own element so it can be set in bold, and the sentence
    // still reads as the server wrote it -- which is what the row announces.
    expect(within(row).getByText('Rafsan Zahid')).toBeInTheDocument();
    expect(row).toHaveTextContent('Rafsan Zahid arrived late');
  });

  it('does not push a space into a possessive', async () => {
    // The obvious implementation trims the remainder and re-joins with a space, which turns
    // "Fatema Akter's Sick Leave" into "Fatema Akter 's Sick Leave".
    const panel = await openPanel([
      notification({
        id: 'n2',
        category: 'LEAVE',
        type: 'LEAVE_APPROVED',
        title: "Fatema Akter's Sick Leave was approved",
        body: null,
        actor: actor({ firstName: 'Fatema', lastName: 'Akter', fullName: 'Fatema Akter' }),
      }),
    ]);

    expect(rowIn(panel, 'Fatema Akter')).toHaveTextContent(
      "Fatema Akter's Sick Leave was approved",
    );
  });

  it('leaves a title alone when it does not open with the actor’s name', async () => {
    const panel = await openPanel([
      notification({
        id: 'n4',
        category: 'ANNOUNCEMENT',
        type: 'ANNOUNCEMENT_PUBLISHED',
        title: 'Quarterly all-hands on Thursday',
        body: null,
      }),
    ]);

    expect(rowIn(panel, 'Quarterly all-hands on Thursday')).toHaveTextContent(
      'Quarterly all-hands on Thursday',
    );
  });

  it('draws a notification nobody sent without inventing a person for it', async () => {
    const panel = await openPanel([
      notification({
        id: 'n3',
        category: 'CALENDAR',
        type: 'HOLIDAY_DECLARED',
        title: 'Victory Day is a public holiday',
        body: 'Thursday, 16 December',
        actor: null,
      }),
    ]);

    expect(rowIn(panel, 'Victory Day is a public holiday')).toBeInTheDocument();
    // No photograph, and no initials chip standing in for somebody who does not exist.
    expect(panel.querySelector('img')).toBeNull();
    expect(within(panel).queryByText('RZ')).not.toBeInTheDocument();
  });
});
