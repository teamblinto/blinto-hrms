import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { App } from '@/app/app';
import { SessionProvider } from '@/features/auth/session-provider';
import {
  buildLeaveRequest,
  buildTeamDashboard,
  buildUser,
  mockApi,
  requestedUrl,
} from '@/test/api-mock';
import type { LeaveRequest, SessionUser } from '@repo/types';

/** HR, and not the person whose leave it is: the default fixture shares the employee's id. */
const HR = buildUser('HR', { id: '88888888-8888-4888-8888-888888888888' });

/** A manager: an employee somebody reports to, which is what opens Team Operations. */
const MANAGER = buildUser('EMPLOYEE', {
  id: '99999999-9999-4999-8999-999999999999',
  firstName: 'Farhana',
  lastName: 'Karim',
  fullName: 'Farhana Karim',
  permissions: [...buildUser('EMPLOYEE').permissions, 'leave:approve:reports'],
});

const MANAGER_SUMMARY = {
  id: MANAGER.id,
  employeeId: MANAGER.employeeId,
  employeeCode: MANAGER.employeeCode,
  firstName: MANAGER.firstName,
  lastName: MANAGER.lastName,
  fullName: MANAGER.fullName,
  designation: MANAGER.designation,
  department: MANAGER.department,
  avatarUrl: null,
};

function renderTeamOperations(
  overseen: LeaveRequest[] = [buildLeaveRequest({ manager: MANAGER_SUMMARY })],
  user: SessionUser = MANAGER,
): void {
  const first = overseen[0];

  mockApi({
    user,
    routes: {
      '/dashboard/team': { ...buildTeamDashboard(), pendingLeaveRequests: [] },
      '/leave/requests/overseen': overseen,
      ...(first
        ? {
            [`/leave/requests/${first.id}/propose-change`]: first,
            [`/leave/requests/${first.id}/propose-cancel`]: first,
          }
        : {}),
    },
  });

  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MemoryRouter initialEntries={['/team-operations']}>
        <SessionProvider>
          <App />
        </SessionProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

/** The card, addressed by its heading and walked up to the panel that holds the table. */
async function card(): Promise<HTMLElement> {
  const heading = await screen.findByRole('heading', { name: 'Leave You Oversee' });
  const table = await screen.findByRole('table', { name: 'Approved leave you oversee' });

  // The nearest ancestor shared by the heading and the table is the card itself.
  let panel: HTMLElement | null = heading;

  while (panel && !panel.contains(table)) {
    panel = panel.parentElement;
  }

  return panel!;
}

async function sentTo(suffix: string, method: string): Promise<Record<string, unknown>> {
  return waitFor(() => {
    const call = vi
      .mocked(fetch)
      .mock.calls.find(
        ([url, init]) => requestedUrl(url).endsWith(suffix) && init?.method === method,
      );

    expect(call).toBeDefined();

    const body = call?.[1]?.body;

    return JSON.parse(typeof body === 'string' ? body : '{}') as Record<string, unknown>;
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('the leave a manager oversees', () => {
  it('lists it without any handover question: handover tracking is disabled', async () => {
    renderTeamOperations();

    const panel = await card();

    expect(within(panel).getByText('Imran Hossain')).toBeInTheDocument();
    expect(within(panel).getByText('By policy')).toBeInTheDocument();
    expect(within(panel).queryByRole('radio')).not.toBeInTheDocument();
    expect(within(panel).queryByText(/handed over/i)).not.toBeInTheDocument();
  });

  it('shows a half day as a half day, with its half', async () => {
    renderTeamOperations([
      buildLeaveRequest({
        manager: MANAGER_SUMMARY,
        durationType: 'HALF_DAY',
        halfDayPeriod: 'SECOND_HALF',
        requestedDays: 0.5,
        startDate: '2026-12-21',
        endDate: '2026-12-21',
      }),
    ]);

    expect(within(await card()).getByText('Half day · Second half (0.5 day)')).toBeInTheDocument();
  });

  it('never asks about the handover in the dialog either', async () => {
    renderTeamOperations();

    await userEvent.click(within(await card()).getByRole('button', { name: 'Manage' }));

    const dialog = await screen.findByRole('dialog');

    expect(within(dialog).queryByRole('radio')).not.toBeInTheDocument();
    expect(within(dialog).queryByText('Work handed over')).not.toBeInTheDocument();
  });

  it('offers nothing to change on leave that is already in the past', async () => {
    renderTeamOperations([
      buildLeaveRequest({
        manager: MANAGER_SUMMARY,
        lockState: 'HISTORICAL',
        startDate: '2026-01-05',
        endDate: '2026-01-06',
      }),
    ]);

    await userEvent.click(within(await card()).getByRole('button', { name: 'Manage' }));

    const dialog = await screen.findByRole('dialog');

    expect(within(dialog).getByText(/in the past, so it is read-only/)).toBeInTheDocument();
    expect(
      within(dialog).queryByRole('button', { name: 'Suggest different dates' }),
    ).not.toBeInTheDocument();
  });

  it('opens the manager’s controls, and sends a suggested change', async () => {
    renderTeamOperations();

    await userEvent.click(within(await card()).getByRole('button', { name: 'Manage' }));

    const dialog = await screen.findByRole('dialog');

    await userEvent.click(within(dialog).getByRole('button', { name: 'Suggest different dates' }));
    await userEvent.clear(within(dialog).getByLabelText('Start Date'));
    await userEvent.type(within(dialog).getByLabelText('Start Date'), '2026-12-28');
    await userEvent.clear(within(dialog).getByLabelText('End Date'));
    await userEvent.type(within(dialog).getByLabelText('End Date'), '2026-12-29');
    await userEvent.type(within(dialog).getByLabelText('Why'), 'The release is that week.');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Send suggestion' }));

    expect(await sentTo('/propose-change', 'POST')).toEqual({
      startDate: '2026-12-28',
      endDate: '2026-12-29',
      note: 'The release is that week.',
    });
  });

  it('gives the manager the dates, and no way to call the leave off', async () => {
    /*
     * The manager's whole remit now. Asking an employee to give granted days back is HR's,
     * and it is taken on Employee Leaves beside the decision it belongs with.
     */
    renderTeamOperations();

    await userEvent.click(within(await card()).getByRole('button', { name: 'Manage' }));

    const dialog = await screen.findByRole('dialog');

    expect(
      within(dialog).getByRole('button', { name: 'Suggest different dates' }),
    ).toBeInTheDocument();
    expect(
      within(dialog).queryByRole('button', { name: 'Ask to cancel this leave' }),
    ).not.toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument();
  });

  it('lets HR ask the employee to cancel, with a reason', async () => {
    /*
     * Somebody is being asked to give up days off they had been told they were having, so
     * HR asks and the employee answers -- nothing is cancelled here. The reason is the whole
     * of the question, which is why the button waits for one.
     */
    renderTeamOperations([buildLeaveRequest({ manager: MANAGER_SUMMARY })], HR);

    await userEvent.click(within(await card()).getByRole('button', { name: 'Manage' }));

    const dialog = await screen.findByRole('dialog');

    await userEvent.click(within(dialog).getByRole('button', { name: 'Ask to cancel this leave' }));

    const ask = within(dialog).getByRole('button', { name: 'Ask them to cancel' });

    expect(ask).toBeDisabled();
    expect(within(dialog).getByText(/Their leave stands until they agree/)).toBeInTheDocument();

    await userEvent.type(
      within(dialog).getByLabelText(/Tell them why/),
      'We need you for the audit.',
    );
    await userEvent.click(ask);

    expect(await sentTo('/propose-cancel', 'POST')).toEqual({
      reason: 'We need you for the audit.',
    });
  });

  it('gives HR the list without the manager’s controls on somebody else’s report', async () => {
    /*
     * HR decides leave; suggesting other dates is the manager's. On somebody else's report HR
     * sees the leave, and can only ask the employee to cancel it.
     */
    renderTeamOperations([buildLeaveRequest({ manager: MANAGER_SUMMARY })], HR);

    await userEvent.click(within(await card()).getByRole('button', { name: 'Manage' }));

    const dialog = await screen.findByRole('dialog');

    expect(
      within(dialog).queryByRole('button', { name: 'Suggest different dates' }),
    ).not.toBeInTheDocument();
    expect(within(dialog).queryByRole('radio')).not.toBeInTheDocument();
    // What HR does get on granted leave: the question, never the act.
    expect(
      within(dialog).getByRole('button', { name: 'Ask to cancel this leave' }),
    ).toBeInTheDocument();
  });

  it('lets HR ask to cancel even for somebody with no manager named', async () => {
    /*
     * Asking somebody to cancel follows from deciding leave rather than from managing the
     * person, so HR keeps it whoever the manager is.
     */
    renderTeamOperations([buildLeaveRequest({ manager: null, handover: null })], HR);

    await userEvent.click(within(await card()).getByRole('button', { name: 'Manage' }));

    const dialog = await screen.findByRole('dialog');

    expect(within(dialog).queryByRole('radio')).not.toBeInTheDocument();
    expect(
      within(dialog).queryByRole('button', { name: 'Suggest different dates' }),
    ).not.toBeInTheDocument();
    expect(
      within(dialog).getByRole('button', { name: 'Ask to cancel this leave' }),
    ).toBeInTheDocument();
  });

  it('is not there at all when there is nothing to oversee', async () => {
    // An empty panel above the report and the roster is a screenful saying nothing.
    renderTeamOperations([]);

    expect(await screen.findByRole('heading', { name: /team operations/i })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Leave You Oversee' })).not.toBeInTheDocument();
  });
});
