import type { CalendarEvent, CalendarMonth, PersonRef } from '@repo/types';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { makeUser, renderWithApp, stubApi } from '@/lib/test-utils';

import CalendarPage from './calendar-page';
import EventDialog from './event-dialog';
import { parseHolidayLines } from './holiday-lines';
import HolidaysDialog from './holidays-dialog';
import KindDialog from './kind-dialog';

const person = (id: string, fullName: string): PersonRef => ({
  id,
  employeeCode: `BLT-${id}`,
  fullName,
  jobTitle: null,
  role: 'EMPLOYEE',
  employmentType: 'FULL_TIME',
  trialEndsOn: null,
  departmentId: 'd-design',
  departmentName: 'Design',
  avatarFileId: null,
  joinedOn: '2025-01-01',
});

const event = (over: Partial<CalendarEvent> = {}): CalendarEvent => ({
  id: 'e1',
  title: 'Planning',
  type: 'TRAINING',
  startDate: '2026-12-14',
  endDate: '2026-12-15',
  timeText: 'All day',
  placeText: 'To be confirmed',
  audienceText: 'All departments',
  description: null,
  canEdit: false,
  startTime: null,
  endTime: null,
  place: null,
  audience: 'ALL',
  departmentId: null,
  ...over,
});

const month = (manage: boolean): CalendarMonth => ({
  month: '2026-12',
  holidays: [{ date: '2026-12-16', name: 'Victory Day' }],
  events: [event({ canEdit: manage })],
  leave: [
    // Fri 4 to Mon 7: the weekend in between shows nothing.
    {
      id: 'l1',
      person: person('ana', 'Md Ana Rahman'),
      type: manage ? 'SICK' : null,
      typeName: manage ? 'Sick' : null,
      everyDay: false,
      from: '2026-12-04',
      to: '2026-12-07',
      half: null,
    },
    {
      id: 'l2',
      person: person('u-employee', 'Employee Person'),
      type: 'ANNUAL',
      typeName: 'Annual',
      everyDay: false,
      from: '2026-12-09',
      to: '2026-12-09',
      half: null,
    },
  ],
});

const routes = (manage: boolean) => ({
  '/calendar/month': month(manage),
  '/calendar/holidays': [{ date: '2026-12-16', name: 'Victory Day' }],
  '/calendar/events/e1': event({ canEdit: manage }),
});

const grid = () => document.querySelector<HTMLElement>('.cal')!;

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('CalendarPage', () => {
  it('shows colleagues only "On leave", my own leave type, and multi-day events every day', async () => {
    stubApi(routes(false));
    renderWithApp(<CalendarPage />, { path: '/calendar?m=2026-12' });

    expect(await within(grid()).findAllByTitle('Md Ana Rahman: On leave')).toHaveLength(2); // Fri + Mon
    expect(within(grid()).getByTitle('Employee Person: Annual')).toHaveClass('ev', 'evp', 'annual');
    // Photo (initials here) instead of the name; the name stays for screen readers.
    expect(
      within(grid()).getByTitle('Employee Person: Annual').querySelector('.av.xxs'),
    ).not.toBeNull();
    expect(within(grid()).getByText('Employee Person:')).toHaveClass('sr');
    expect(within(grid()).getAllByRole('button', { name: 'Planning' })).toHaveLength(2);
    expect(within(grid()).getByText('Victory Day')).toHaveClass('ev', 'holiday');
    expect(screen.getByText('See schedules, holidays and company events.')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'December 2026' })).toBeInTheDocument();
    expect([...document.querySelectorAll('.legend button')].map((b) => b.textContent)).toEqual([
      'On leave',
      'Company event',
      'Public holiday',
    ]);
    expect(screen.queryByRole('link', { name: 'Create event' })).not.toBeInTheDocument();
  });

  it('gives HR-family the leave types, Create event and Export PDF', async () => {
    stubApi(routes(true));
    const print = vi.spyOn(window, 'print').mockImplementation(() => undefined);
    renderWithApp(<CalendarPage />, {
      user: makeUser({ role: 'HR' }),
      path: '/calendar?m=2026-12',
    });

    expect((await within(grid()).findAllByTitle('Md Ana Rahman: Sick'))[0]).toHaveClass(
      'ev',
      'sick',
    );
    expect([...document.querySelectorAll('.legend button')].map((b) => b.textContent)).toEqual([
      'Annual',
      'Casual',
      'Sick',
      'Company event',
      'Public holiday',
    ]);
    expect(screen.getByText('Manage schedules, holidays and company events.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Export PDF' }));
    expect(print).toHaveBeenCalled();
    expect(screen.getByRole('link', { name: 'Create event' })).toHaveAttribute(
      'href',
      '/calendar?d=event&m=2026-12',
    );
  });

  it('moves between months and opens a legend kind with the month kept', async () => {
    stubApi(routes(false));
    renderWithApp(<CalendarPage />, { path: '/calendar?m=2026-12' });

    await userEvent.click(screen.getByRole('button', { name: 'Next month' }));
    expect(screen.getByRole('heading', { name: 'January 2027' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Previous month' }));
    await userEvent.click(screen.getByRole('button', { name: 'Public holiday' }));
    expect(screen.getByTestId('location')).toHaveTextContent(
      '/calendar?d=kind&id=holiday&m=2026-12',
    );
  });
});

describe('KindDialog', () => {
  const open = (id: string, manage: boolean) => {
    stubApi(routes(manage));
    const params = new URLSearchParams({ d: 'kind', id, m: '2026-12' });
    renderWithApp(<KindDialog d="kind" params={params} onClose={vi.fn()} />, {
      user: makeUser({ role: manage ? 'HR' : 'EMPLOYEE' }),
      path: `/calendar?${params.toString()}`,
    });
  };

  it('lists one leave type for HR', async () => {
    open('sick', true);
    expect(await screen.findByRole('dialog', { name: 'Sick leave' })).toBeInTheDocument();
    expect(await screen.findByText('December 2026, 1 item')).toBeInTheDocument();
    expect(screen.getByText('Dec 4 to Dec 7, 2026, Sick leave')).toBeInTheDocument();
  });

  it('lists events with links to their details', async () => {
    open('event', false);
    const link = await screen.findByRole('link', { name: /Planning/ });
    expect(link).toHaveAttribute('href', '/calendar?d=details&id=e1&m=2026-12');
    expect(link).toHaveTextContent('Mon, Dec 14, All day');
  });

  it('refuses leave types to colleagues', () => {
    open('annual', false);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});

describe('EventDialog', () => {
  it('renders nothing for employees', () => {
    stubApi(routes(false));
    renderWithApp(<EventDialog d="event" params={new URLSearchParams()} onClose={vi.fn()} />);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('requires a title and dates', async () => {
    stubApi(routes(true));
    renderWithApp(<EventDialog d="event" params={new URLSearchParams()} onClose={vi.fn()} />, {
      user: makeUser({ role: 'HR' }),
    });
    await userEvent.click(await screen.findByRole('button', { name: 'Save event' }));
    expect(await screen.findAllByText('This field is required.')).toHaveLength(3);
  });

  it('checks the end date and saves an edit', async () => {
    const fetchMock = stubApi({
      ...routes(true),
      '/calendar/events/e1': event({
        canEdit: true,
        startDate: '2026-12-15',
        endDate: '2026-12-14',
      }),
    });
    renderWithApp(
      <EventDialog d="event" params={new URLSearchParams({ id: 'e1' })} onClose={vi.fn()} />,
      { user: makeUser({ role: 'HR' }), path: '/calendar?d=event&id=e1' },
    );
    const title = await screen.findByRole('textbox', { name: 'Event title' });
    expect(screen.getByRole('dialog', { name: 'Edit event' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Save event' }));
    expect(
      await screen.findByText('End date must be on or after the start date.'),
    ).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ method: 'PATCH' }),
    );

    await userEvent.clear(title);
    await userEvent.type(title, 'Offsite');
    expect(title).toHaveValue('Offsite');
  });

  it('sends the saved fields and returns to the event month', async () => {
    const fetchMock = stubApi({
      ...routes(true),
      '/calendar/events/e1': event({ canEdit: true, description: 'Old' }),
    });
    renderWithApp(
      <EventDialog d="event" params={new URLSearchParams({ id: 'e1' })} onClose={vi.fn()} />,
      { user: makeUser({ role: 'HR' }), path: '/calendar?d=event&id=e1' },
    );
    const title = await screen.findByRole('textbox', { name: 'Event title' });
    await userEvent.clear(title);
    await userEvent.type(title, '  Offsite ');
    await userEvent.click(screen.getByRole('button', { name: 'Save event' }));

    await waitFor(() => {
      expect(screen.getByTestId('location')).toHaveTextContent('/calendar?m=2026-12');
    });
    const patch = fetchMock.mock.calls.find(
      (c) => (c[1] as RequestInit | undefined)?.method === 'PATCH',
    );
    expect(JSON.parse((patch?.[1] as RequestInit).body as string)).toEqual({
      title: 'Offsite',
      type: 'TRAINING',
      startDate: '2026-12-14',
      endDate: '2026-12-15',
      description: 'Old',
      startTime: null,
      endTime: null,
      place: null,
      audience: 'ALL',
      departmentId: null,
    });
    expect(await screen.findByText('Event saved')).toBeInTheDocument();
  });

  it('checks the time, sends place and audience, and can delete the event', async () => {
    const day = { startDate: '2026-12-14', endDate: '2026-12-14' };
    const fetchMock = stubApi({
      ...routes(true),
      '/departments': [{ id: 'd-design', name: 'Design', lead: null }],
      '/calendar/events/e1': event({ canEdit: true, ...day, startTime: 600, endTime: 690 }),
    });
    const sent = (method: string) =>
      fetchMock.mock.calls.find((c) => (c[1] as RequestInit | undefined)?.method === method);
    renderWithApp(
      <EventDialog d="event" params={new URLSearchParams({ id: 'e1' })} onClose={vi.fn()} />,
      { user: makeUser({ role: 'HR' }), path: '/calendar?d=event&id=e1' },
    );
    const user = userEvent.setup();
    const end = await screen.findByRole('combobox', { name: /^End time/ });
    expect(screen.getByRole('combobox', { name: /^Start time/ })).toHaveValue('10:00 AM');
    await user.clear(end);
    await user.type(end, '9:00 AM');
    await user.click(screen.getByRole('button', { name: 'Save event' }));
    expect(await screen.findByText('End time must be after the start time.')).toBeInTheDocument();

    await user.clear(end);
    await user.type(end, '11:00 AM');
    await user.type(screen.getByRole('textbox', { name: /^Place/ }), 'Room 2');
    await user.click(screen.getByRole('button', { name: /^Visible to:/ }));
    await user.click(await screen.findByRole('option', { name: 'Design' }));
    await user.click(screen.getByRole('button', { name: 'Save event' }));
    await waitFor(() => {
      expect(sent('PATCH')).toBeDefined();
    });
    expect(JSON.parse((sent('PATCH')?.[1] as RequestInit).body as string)).toMatchObject({
      startTime: 600,
      endTime: 660,
      place: 'Room 2',
      audience: 'DEPARTMENT',
      departmentId: 'd-design',
    });

    await user.click(screen.getByRole('button', { name: 'Delete' }));
    expect(await screen.findByText(/This cannot be undone/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Delete event' }));
    await waitFor(() => {
      expect(sent('DELETE')).toBeDefined();
    });
  });
});

describe('HolidaysDialog', () => {
  it('parses pasted lines in both date styles and points at bad ones', () => {
    expect(
      parseHolidayLines(
        '2027-12-16, Victory Day\n26/3/2027\tIndependence Day\n\nno date here\n2027-02-30, Nope',
      ),
    ).toEqual({
      lines: [
        { date: '2027-12-16', name: 'Victory Day' },
        { date: '2027-03-26', name: 'Independence Day' },
      ],
      bad: [3, 4],
    });
  });

  it('renders nothing for employees', () => {
    stubApi(routes(false));
    renderWithApp(<HolidaysDialog d="holidays" params={new URLSearchParams()} onClose={vi.fn()} />);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it("lists the year's holidays and sends a pasted list", async () => {
    const posted: unknown[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn((input: string | URL, init?: RequestInit) => {
        if (init?.method === 'POST') posted.push(JSON.parse(init.body as string));
        const body =
          init?.method === 'POST'
            ? { added: 1, existing: 1 }
            : [{ date: '2026-12-16', name: 'Victory Day' }];
        return Promise.resolve(new Response(JSON.stringify(body), { status: 200 }));
      }),
    );
    renderWithApp(
      <HolidaysDialog d="holidays" params={new URLSearchParams()} onClose={vi.fn()} />,
      {
        user: makeUser({ role: 'HR' }),
      },
    );
    expect(await screen.findByText('Victory Day')).toBeInTheDocument();
    expect(screen.getByText('Wed, Dec 16, 2026')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Remove Victory Day' })).toBeInTheDocument();

    const user = userEvent.setup();
    await user.click(screen.getByText('Add many at once'));
    const box = screen.getByLabelText('One holiday per line: date, name');
    await user.type(box, 'oops');
    await user.click(screen.getByRole('button', { name: 'Add holidays' }));
    expect(await screen.findByText(/Check line 1\./)).toBeInTheDocument();

    await user.clear(box);
    await user.type(box, '2026-12-16, Victory Day{enter}2026-12-25, Christmas Day');
    await user.click(screen.getByRole('button', { name: 'Add holidays' }));
    expect(await screen.findByText('1 holiday added, 1 already there')).toBeInTheDocument();
    expect(posted).toEqual([
      {
        holidays: [
          { date: '2026-12-16', name: 'Victory Day' },
          { date: '2026-12-25', name: 'Christmas Day' },
        ],
      },
    ]);
  });
});
