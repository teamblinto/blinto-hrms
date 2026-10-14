import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { App } from '@/app/app';
import { SessionProvider } from '@/features/auth/session-provider';
import { buildUser, failsWith, mockApi, requestedUrl } from '@/test/api-mock';

const MUKTA = {
  id: '22222222-2222-4222-8222-222222222222',
  employeeId: 'EMP-0003',
  employeeCode: 'BLT-0003',
  firstName: 'Mukta',
  lastName: 'Rahman',
  fullName: 'Mukta Rahman',
  avatarUrl: null,
  designation: 'Engineer',
  department: 'Engineering',
};

/** Mukta's 13 October: in at 09:40, late. */
const LATE_DAY = {
  id: 'record-1',
  attendanceDate: '2026-10-13',
  firstClockInAt: '2026-10-13T03:40:00.000Z',
  lastClockOutAt: '2026-10-13T12:00:00.000Z',
  attendanceStatus: 'LATE',
  totalWorkSeconds: 30_000,
  requiresReview: false,
  note: null,
  unauthorizedAbsence: null,
};

function renderDashboard(
  role: 'ADMIN' | 'HR' | 'EMPLOYEE',
  routes: Record<string, unknown> = {},
  permissions?: string[],
): ReturnType<typeof userEvent.setup> {
  const user = buildUser(role);
  mockApi({
    user: permissions ? { ...user, permissions: permissions as typeof user.permissions } : user,
    routes: {
      '/users/directory': [MUKTA],
      [`/attendance/users/${MUKTA.id}`]: [LATE_DAY],
      [`/attendance/users/${MUKTA.id}/days/2026-10-13/clock-in`]: {
        ...LATE_DAY,
        firstClockInAt: '2026-10-13T03:05:00.000Z',
        attendanceStatus: 'BUFFER',
      },
      ...routes,
    },
  });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });

  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/dashboard']}>
        <SessionProvider>
          <App />
        </SessionProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );

  return userEvent.setup();
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('adjusting a clock-in from the dashboard', () => {
  it('sets the time for the chosen employee and day, asking for nothing else', async () => {
    const user = renderDashboard('HR');

    await user.click(await screen.findByRole('button', { name: 'Adjust Clock-in' }));
    const dialog = await screen.findByRole('dialog', { name: 'Adjust clock-in' });

    // No reason box: the employee, the day and the time are the whole form.
    expect(within(dialog).queryByRole('textbox')).not.toBeInTheDocument();

    await user.selectOptions(
      await within(dialog).findByRole('combobox', { name: 'Employee' }),
      MUKTA.id,
    );
    const date = within(dialog).getByLabelText('Date');
    await user.clear(date);
    await user.type(date, '2026-10-13');
    await user.type(within(dialog).getByLabelText('Clock-in time'), '09:05');

    // What the day says now, before it is changed.
    expect(
      await within(dialog).findByText(/Currently clocked in at .*, late\./),
    ).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: 'Save' }));

    await waitFor(() => {
      const call = vi
        .mocked(fetch)
        .mock.calls.find(
          ([url, init]) =>
            requestedUrl(url).endsWith(`/attendance/users/${MUKTA.id}/days/2026-10-13/clock-in`) &&
            init?.method === 'PUT',
        );

      expect(call?.[1]).toMatchObject({ body: JSON.stringify({ time: '09:05' }) });
    });
    // Closed, and the confirmation says how the day reads now.
    expect(await screen.findByText(/within the grace period/)).toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: 'Adjust clock-in' })).not.toBeInTheDocument();
  });

  it('says why when the server refuses, and stays open', async () => {
    const user = renderDashboard('HR', {
      [`/attendance/users/${MUKTA.id}/days/2026-10-13/clock-in`]: failsWith(
        400,
        'CLOCK_IN_AFTER_CLOCK_OUT',
      ),
    });

    await user.click(await screen.findByRole('button', { name: 'Adjust Clock-in' }));
    const dialog = await screen.findByRole('dialog', { name: 'Adjust clock-in' });
    await user.selectOptions(
      await within(dialog).findByRole('combobox', { name: 'Employee' }),
      MUKTA.id,
    );
    const date = within(dialog).getByLabelText('Date');
    await user.clear(date);
    await user.type(date, '2026-10-13');
    await user.type(within(dialog).getByLabelText('Clock-in time'), '18:30');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));

    expect(await within(dialog).findByRole('alert')).toBeInTheDocument();
  });

  it('is not offered to an employee', async () => {
    renderDashboard('EMPLOYEE');

    await screen.findByRole('region', { name: 'Quick Actions' });
    expect(screen.queryByRole('button', { name: 'Adjust Clock-in' })).not.toBeInTheDocument();
  });

  it('is offered to anybody granted the permission', async () => {
    const employee = buildUser('EMPLOYEE');
    renderDashboard('EMPLOYEE', {}, [...employee.permissions, 'attendance:correct']);

    expect(await screen.findByRole('button', { name: 'Adjust Clock-in' })).toBeInTheDocument();
  });
});

describe('the access levels', () => {
  it('are offered by name alone', async () => {
    const user = renderDashboard('ADMIN', {
      '/users': {
        items: [],
        total: 0,
        page: 1,
        pageSize: 20,
        totalPages: 1,
      },
    });

    await user.click(await screen.findByRole('link', { name: 'Workforce' }));
    await user.click(await screen.findByRole('button', { name: 'Onboard employee' }));

    const dialog = await screen.findByRole('dialog');
    const level = within(dialog).getByRole('combobox', { name: /access level/i });
    const labels = within(level)
      .getAllByRole('option')
      .map((option) => option.textContent)
      .filter((text) => text && !/select/i.test(text));

    expect(labels).toEqual(['Admin', 'HR', 'Employee']);
  });
});
