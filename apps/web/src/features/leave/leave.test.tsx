import type {
  LeaveBalancesResponse,
  LeaveCategoryView,
  LeavePreview,
  LeaveRulesView,
  PersonBalance,
} from '@repo/types';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { setClockBase } from '@/lib/clock';
import { makeUser, renderWithApp } from '@/lib/test-utils';

import AdjustBalanceDialog from './adjust-balance-dialog';
import CategoryDialog from './category-dialog';
import CategoryPeopleDialog from './category-people-dialog';
import DecideLeaveDialog from './decide-leave-dialog';
import ExcuseDialog from './excuse-dialog';
import { detail, item, mockApi, overview, person } from './fixtures.test-util';
import { handoverStore, leaveFormStore } from './form-store';
import { SickTag } from './parts';
import { BalanceRows, TeamLeaveTable } from './index';
import LeavePolicyDialog from './leave-policy-dialog';
import LeaveBalancesPage from './leave-balances-page';
import LeaveQueuePage from './leave-queue-page';
import LeaveRequestPage from './leave-request-page';
import LeaveRulesPage from './leave-rules-page';
import LeaveSummaryDialog from './leave-summary-dialog';
import MyLeavePage from './my-leave-page';

const category = (over: Partial<LeaveCategoryView> = {}): LeaveCategoryView => ({
  code: 'STUDY',
  name: 'Study',
  days: 5,
  per: 'YEAR',
  count: 'WORK',
  employmentTypes: ['FULL_TIME'],
  monthsOfService: 0,
  assignedOnly: false,
  core: false,
  active: true,
  people: 0,
  ...over,
});
const PATERNITY = category({
  code: 'PATERNITY',
  name: 'Paternity',
  days: 7,
  per: 'EVENT',
  assignedOnly: true,
  people: 1,
});

const RULES: LeaveRulesView = {
  version: 1,
  rules: {
    trial: { PROBATION: 3, INTERN: 3 },
    notice: { ANNUAL: 21, CASUAL: 3, WEDDING: 20 },
    sickCert: 3,
    maxAnnualAtOnce: 7,
    maxCasualPerMonth: 2,
    maxCasualInRow: 3,
  },
  notes: ['Check with your team if someone is already on leave on your dates.'],
  changes: [],
  peopleCounts: { FULL_TIME: 5, PROBATION: 1, INTERN: 0 },
  canEdit: true,
  categories: [category({ code: 'ANNUAL', name: 'Annual', days: 14, core: true }), PATERNITY],
  scheduled: [],
};

const PREVIEW: LeavePreview = {
  strip: {
    daysSelected: 2,
    weekendDays: 0,
    publicHolidays: 0,
    leaveDays: 2,
    daysWithoutPay: 0,
    leftAfter: 8,
    leftAfterLabel: 'Annual left after',
  },
  holidaysNote: '',
  calls: [
    {
      kind: 'warn',
      text: "Annual leave normally needs 21 calendar days' notice. This gives 19. HR will review it as an exception.",
    },
  ],
  needsCertificate: false,
  hasDatesWarning: true,
  sendTo: 'Lead Person',
  summary: {
    days: 2,
    splitText: '',
    breakdown: [
      { date: '2026-12-21', part: 'FULL' },
      { date: '2026-12-22', part: 'FULL' },
    ],
    notCounted: '',
    checks: [
      {
        kind: 'warn',
        text: "Annual leave normally needs 21 calendar days' notice. This gives 19. HR will review it as an exception.",
      },
    ],
  },
};

const filled = {
  type: 'ANNUAL' as const,
  half: null,
  from: '2026-12-21',
  to: '2026-12-22',
  urgency: 'REGULAR' as const,
  reason: 'Family trip.',
  handover: 'Other Person covers for me.',
  attachmentFileId: null,
  attachment: null,
};

beforeEach(() => {
  setClockBase('Asia/Dhaka', '2026-12-02T04:00:00Z'); // the fixtures' today
  handoverStore.set('');
  leaveFormStore.clear();
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe('BalanceRows (leave.js:16-19)', () => {
  it('shows left/over, taken and pending', () => {
    renderWithApp(
      <BalanceRows
        rows={[
          {
            type: 'ANNUAL',
            name: 'Annual',
            carried: 0,
            total: 14,
            used: 3,
            booked: 1,
            pending: 2,
            left: 10,
            over: 0,
          },
          {
            type: 'CASUAL',
            name: 'Casual',
            carried: 0,
            total: 1,
            used: 2,
            booked: 0,
            pending: 0,
            left: 0,
            over: 1,
          },
        ]}
      />,
    );
    expect(screen.getByText('10 days left')).toBeInTheDocument();
    expect(screen.getByText('4 of 14 taken')).toBeInTheDocument();
    expect(screen.getByText('2 days pending')).toBeInTheDocument();
    expect(screen.getByText('1 day over')).toBeInTheDocument();
    expect(
      screen.getByRole('img', { name: 'Annual: 10 of 14 days left, 2 pending' }),
    ).toBeInTheDocument();
  });
});

describe('My Leave (leave.js:71-83)', () => {
  const routes = (extra: Record<string, unknown> = {}) =>
    mockApi({
      '/leave/overview/me': overview(),
      '/leave/requests': [
        item(),
        item({
          id: 'r2',
          status: 'REJECTED',
          statusText: 'Rejected',
          finalNote: 'Busy week.',
          from: '2026-11-02',
          to: '2026-11-02',
          days: 1,
        }),
        item({
          id: 'r3',
          status: 'APPROVED',
          statusText: 'Approved',
          from: '2026-10-05',
          to: '2026-10-05',
          days: 1,
          canWithdraw: false, // already taken
          policy: {
            state: 'BROKE',
            breaks: ['Applied 2 days before. Policy asks for 21 days.'],
            exceptionNote: null,
            exceptionEvidence: null,
            canExcuse: false,
          },
        }),
      ],
      '/leave/draft': null,
      'POST /leave/preview': PREVIEW,
      ...extra,
    });

  it('shows KPIs, balances and the history with notes and policy', async () => {
    routes();
    renderWithApp(<MyLeavePage />, { path: '/leaves' });
    expect(await screen.findByText('50%')).toBeInTheDocument();
    expect(screen.getByText('33 of 38')).toBeInTheDocument();
    expect(await screen.findByText('Showing 3 of 3 requests')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Withdraw' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Ask for review' })).toBeInTheDocument();
    expect(screen.getByText('Busy week.', { exact: false })).toBeInTheDocument();
    expect(screen.getByText('Did not follow')).toBeInTheDocument();
    const why = screen.getByRole('button', {
      name: 'Why: Applied 2 days before. Policy asks for 21 days.',
    });
    expect(why).toHaveAttribute('data-tip', 'Why it did not follow policy');
    expect(why).toHaveAttribute('data-tipl', 'Applied 2 days before. Policy asks for 21 days.');
  });

  it('puts Ask for review / Withdraw in a trailing Action column, no Length column', async () => {
    routes();
    renderWithApp(<MyLeavePage />, { path: '/leaves' });
    await screen.findByText('Showing 3 of 3 requests');
    const heads = screen.getAllByRole('columnheader').map((h) => h.textContent);
    expect(heads).not.toContain('Length');
    expect(heads.at(-1)).toBe('Action');
    expect(screen.getByRole('columnheader', { name: 'Action' })).toHaveClass('num');
    const withdraw = screen.getByRole('button', { name: 'Withdraw' });
    expect(withdraw).toHaveClass('btn', 'sm', 'pri');
    expect(withdraw.closest('td')).toHaveAttribute('data-label', 'Action');
    expect(screen.getByRole('button', { name: 'Ask for review' }).closest('td')).toHaveAttribute(
      'data-label',
      'Action',
    );
  });

  it('has a phone-only Apply for leave button, hidden while applying', async () => {
    routes();
    const { unmount } = renderWithApp(<MyLeavePage />, { path: '/leaves' });
    const link = await screen.findByRole('link', { name: 'Apply for leave' });
    expect(link).toHaveAttribute('href', '/leaves/apply');
    expect(link).toHaveClass('btn', 'pri');
    expect(link.parentElement).toHaveClass('ponly', 'mapply');
    unmount();
    renderWithApp(<MyLeavePage applying />, { path: '/leaves/apply' });
    await screen.findByText('Showing 3 of 3 requests');
    expect(screen.queryByRole('link', { name: 'Apply for leave' })).not.toBeInTheDocument();
  });

  it('withdraws after the prototype confirm', async () => {
    const calls = routes({ 'POST /leave/requests/r1/withdraw': item({ status: 'WITHDRAWN' }) });
    renderWithApp(<MyLeavePage />, { path: '/leaves' });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Withdraw' }));
    expect(
      screen.getByText('It leaves the approval queue and no balance is deducted.'),
    ).toBeInTheDocument();
    await user.click(
      within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Withdraw' }),
    );
    expect(await screen.findByText('Request withdrawn')).toBeInTheDocument();
    expect(calls.some((c) => c.method === 'POST' && c.path === '/leave/requests/r1/withdraw')).toBe(
      true,
    );
  });

  it('withdraws approved leave that has not started, with its own copy', async () => {
    mockApi({
      '/leave/overview/me': overview(),
      '/leave/requests': [item({ status: 'APPROVED', statusText: 'Approved' })],
      '/leave/draft': null,
      'POST /leave/preview': PREVIEW,
      'POST /leave/requests/r1/withdraw': item({ status: 'WITHDRAWN', canWithdraw: false }),
    });
    renderWithApp(<MyLeavePage />, { path: '/leaves' });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Withdraw' }));
    expect(screen.getByText('Withdraw approved leave?')).toBeInTheDocument();
    await user.click(
      within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Withdraw' }),
    );
    expect(await screen.findByText('Leave withdrawn')).toBeInTheDocument();
  });

  it('requires the fields, then opens the summary', async () => {
    routes();
    const user = userEvent.setup();
    const first = renderWithApp(<MyLeavePage />, { path: '/leaves' });
    await user.click(await screen.findByRole('button', { name: 'Submit request' }));
    expect(screen.getByLabelText('Reason / description')).toHaveAccessibleDescription(
      'This field is required.',
    );
    first.unmount();

    leaveFormStore.set(filled);
    renderWithApp(<MyLeavePage />, { path: '/leaves' });
    expect(await screen.findByText('Annual left after')).toBeInTheDocument();
    expect(screen.getByText(/needs 21 calendar days' notice/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Submit request' }));
    await waitFor(() => {
      expect(screen.getByTestId('location')).toHaveTextContent('/leaves?d=summary');
    });
  });

  it('saves the draft and shows the draft chip', async () => {
    const calls = routes({ 'PUT /leave/draft': { id: 'd1', ...filled } });
    leaveFormStore.set(filled);
    renderWithApp(<MyLeavePage />, { path: '/leaves' });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Save as draft' }));
    expect(await screen.findByText('Draft saved')).toBeInTheDocument();
    const put = calls.find((c) => c.method === 'PUT');
    expect(put?.body).toMatchObject({
      type: 'ANNUAL',
      from: '2026-12-21',
      to: '2026-12-22',
      reason: 'Family trip.',
    });
    expect(put?.body).not.toHaveProperty('attachment');
  });

  it('saves a partly filled form as a draft (app.js:75)', async () => {
    const calls = routes({
      'PUT /leave/draft': (b: unknown) => ({
        id: 'd1',
        attachment: null,
        ...(b as object),
      }),
    });
    renderWithApp(<MyLeavePage />, { path: '/leaves' });
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText('Reason / description'), 'Only a reason');
    await user.click(screen.getByRole('button', { name: 'Save as draft' }));
    expect(await screen.findByText('Draft saved')).toBeInTheDocument();
    expect(calls.find((c) => c.method === 'PUT')?.body).toMatchObject({
      type: null,
      from: null,
      to: null,
      reason: 'Only a reason',
    });
    expect(screen.queryByText('This field is required.')).not.toBeInTheDocument();
  });

  it('asks for a review again after a reopen, and says why when it fails', async () => {
    const conflict = new Response(
      JSON.stringify({
        code: 'LEAVE_STATE_CHANGED',
        message: 'This request has changed. Refresh and try again.',
      }),
      { status: 409 },
    );
    routes({
      '/leave/requests': [
        item({
          id: 'r2',
          status: 'REJECTED',
          statusText: 'Rejected',
          finalNote: 'Still busy.',
          reviewState: 'REOPENED',
        }),
      ],
      'POST /leave/requests/r2/review': conflict,
    });
    renderWithApp(<MyLeavePage />, { path: '/leaves' });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Ask for review' }));
    expect(
      await screen.findByText('This request has changed. Refresh and try again.'),
    ).toBeInTheDocument();
  });

  it('shows the API message when a withdraw fails', async () => {
    routes(); // no withdraw route: 404 "Not found."
    renderWithApp(<MyLeavePage />, { path: '/leaves' });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Withdraw' }));
    await user.click(
      within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Withdraw' }),
    );
    expect(await screen.findByText('Not found.')).toBeInTheDocument();
    expect(screen.queryByText('Request withdrawn')).not.toBeInTheDocument();
  });

  it('shows planned changes and leave given each time', async () => {
    routes();
    renderWithApp(<MyLeavePage />, { path: '/leaves' });
    expect(
      await screen.findByText('Annual leave changes from 14 to 16 days on Jan 1, 2027.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Other leave you can take' })).toBeInTheDocument();
    expect(screen.getByText('3 days each time')).toBeInTheDocument();
  });

  it('needs handover notes, and a certificate for longer sick leave', async () => {
    routes({ 'POST /leave/preview': { ...PREVIEW, needsCertificate: true } });
    leaveFormStore.set({ ...filled, type: 'SICK', handover: '' });
    renderWithApp(<MyLeavePage />, { path: '/leaves' });
    const user = userEvent.setup();
    expect(await screen.findByText(/Add your medical certificate here/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Submit request' }));
    expect(await screen.findByLabelText('Handover')).toHaveAccessibleDescription(
      'This field is required.',
    );
    await user.type(screen.getByLabelText('Handover'), 'Other Person covers.');
    await user.click(screen.getByRole('button', { name: 'Submit request' }));
    expect(await screen.findByText('Add your medical certificate.')).toBeInTheDocument();
    expect(screen.getByTestId('location')).not.toHaveTextContent('summary');
  });

  it('sick leave can be a half day', async () => {
    const calls = routes({
      'PUT /leave/draft': (b: unknown) => ({ id: 'd1', attachment: null, ...(b as object) }),
    });
    renderWithApp(<MyLeavePage />, { path: '/leaves' });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: /^Leave type/ }));
    await user.click(screen.getByRole('option', { name: 'Half day (sick)' }));
    await user.click(screen.getByRole('button', { name: 'Second half' }));
    await user.click(screen.getByRole('button', { name: 'Save as draft' }));
    expect(await screen.findByText('Draft saved')).toBeInTheDocument();
    expect(calls.find((c) => c.method === 'PUT')?.body).toMatchObject({ type: 'SICK', half: 'PM' });
  });

  it('trial staff get Casual only with Emergency/Sickness and day length', async () => {
    routes({
      '/leave/overview/me': overview({
        kind: 'TRIAL',
        types: [{ type: 'CASUAL', name: 'Casual', half: true, everyDay: false }],
        events: [],
        planned: [],
      }),
    });
    renderWithApp(<MyLeavePage applying />, {
      path: '/leaves/apply',
      user: makeUser({ employmentType: 'PROBATION', trialEndsOn: '2027-01-04' }),
    });
    expect(await screen.findByDisplayValue('Casual')).toHaveAttribute('readonly');
    expect(screen.getByRole('radio', { name: 'Sickness' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Full day' })).toBeInTheDocument();
    expect(screen.getByText('Apply for leave')).toBeInTheDocument();
  });
});

describe('Leave summary (leave.js:146-153)', () => {
  it('applies and says where it went', async () => {
    const calls = mockApi({
      '/leave/overview/me': overview(),
      'POST /leave/preview': PREVIEW,
      'POST /leave/requests': { request: item(), sentTo: 'Lead Person' },
    });
    leaveFormStore.set(filled);
    const onClose = vi.fn();
    renderWithApp(
      <LeaveSummaryDialog d="summary" params={new URLSearchParams()} onClose={onClose} />,
      { path: '/leaves?d=summary' },
    );
    expect(await screen.findByText('Annual leave')).toBeInTheDocument();
    expect(screen.getByText('All selected days are working days.')).toBeInTheDocument();
    expect(screen.getByText('Mon, Dec 21')).toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Apply' }));
    expect(await screen.findByText('Request sent to Lead Person')).toBeInTheDocument();
    expect(screen.getByTestId('location')).toHaveTextContent(/^\/leaves$/);
    expect(calls.find((c) => c.path === '/leave/requests')?.body).toMatchObject({
      type: 'ANNUAL',
      reason: 'Family trip.',
    });
    expect(calls.find((c) => c.path === '/leave/requests')?.body).not.toHaveProperty('certificate');
    expect(leaveFormStore.get()).toBeNull();
  });
});

describe('Leave policy (leave.js:137-145)', () => {
  it('lists notice, limits and good to know', async () => {
    mockApi({ '/leave/rules': RULES, '/leave/overview/me': overview() });
    renderWithApp(
      <LeavePolicyDialog d="policy" params={new URLSearchParams()} onClose={vi.fn()} />,
    );
    expect(await screen.findByText('21 days')).toBeInTheDocument();
    expect(screen.getByText('Up to 7 days')).toBeInTheDocument();
    expect(
      screen.getByText('3 or more sick days in a row need a medical certificate.'),
    ).toBeInTheDocument();
    expect(
      screen.getByText('14 days a year', { selector: 'li:first-child b' }),
    ).toBeInTheDocument();
    expect(screen.getByText('3 days each time')).toBeInTheDocument();
    expect(screen.getByText('Line manager')).toBeInTheDocument();
    expect(
      screen.getByText('Check with your team if someone is already on leave on your dates.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Edit notice' })).toBeNull();
  });
});

describe('Leave queue (leave.js:84-92)', () => {
  const queue = (options: string[]) => ({
    items: [
      item({ canDecide: true, rank: 0, openChecksCount: 2, urgency: 'EMERGENCY' }),
      item({
        id: 'r9',
        status: 'APPROVED',
        statusText: 'Approved',
        person: person({ id: 'u2', fullName: 'Second Person' }),
      }),
    ],
    pills: [
      { label: 'Team members', value: 3 },
      { label: 'Waiting for you', value: 1 },
    ],
    statusOptions: options,
  });

  it('line manager variant', async () => {
    mockApi({ '/leave/queue': queue(['Pending manager']), '/leave/team-calendar': [] });
    renderWithApp(<LeaveQueuePage />, {
      path: '/team',
      user: makeUser({ leadsDepartmentId: 'd-design' }),
    });
    expect(await screen.findByText('2 to review')).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: 'Team leave requests', level: 1 }),
    ).toBeInTheDocument();
    expect(
      screen.getByText('Approve or reject requests from your team. HR makes the final decision.'),
    ).toBeInTheDocument();
    expect(screen.getByText('Emergency')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Review' })).toHaveAttribute('href', '/team/r1');
    expect(screen.getByRole('link', { name: 'View' })).toHaveAttribute('href', '/team/r9');
    expect(screen.getByText('Showing 2 of 2 requests')).toBeInTheDocument();
    expect(screen.getByText('Team leave calendar')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Leave rules' })).toBeNull();
  });

  it('HR variant has the Requests | Balances | Leave rules tabs', async () => {
    mockApi({ '/leave/queue': queue([]), '/leave/team-calendar': [] });
    renderWithApp(<LeaveQueuePage />, { path: '/team', user: makeUser({ role: 'HR' }) });
    expect(
      await screen.findByRole('heading', { name: 'Leave management', level: 1 }),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Leave rules' })).toHaveAttribute(
      'href',
      '/team/rules',
    );
    expect(screen.getByRole('link', { name: 'Balances' })).toHaveAttribute(
      'href',
      '/team/balances',
    );
  });

  it('TeamLeaveTable lists only manager-step requests I can decide', async () => {
    mockApi({ '/leave/queue': queue([]) });
    renderWithApp(<TeamLeaveTable />, { user: makeUser({ leadsDepartmentId: 'd-design' }) });
    expect(await screen.findByText('Employee Person')).toBeInTheDocument();
    expect(screen.queryByText('Second Person')).toBeNull();
  });
});

describe('Leave request details (leave.js:110-126)', () => {
  const page = (path = '/team/r1') =>
    renderWithApp(
      <Routes>
        <Route path="/team/:requestId" element={<LeaveRequestPage />} />
      </Routes>,
      { path, user: makeUser({ id: 'u-lead', leadsDepartmentId: 'd-design' }) },
    );

  it('shows the request, availability, approval steps and the decision area', async () => {
    mockApi({ '/leave/requests/r1': detail(), '/leave/team-calendar': [] });
    page();
    expect(await screen.findByText('Leave request details')).toBeInTheDocument();
    expect(screen.getByText('Clocked in')).toBeInTheDocument();
    expect(
      screen.getByText('Notice, balance and team coverage are within policy.'),
    ).toBeInTheDocument();
    expect(screen.getByText('Team availability, Dec 21 to Dec 22, 2026')).toBeInTheDocument();
    expect(screen.getByText('Show team leave calendar')).toBeInTheDocument();
    expect(screen.getByText('HR approver')).toBeInTheDocument();
    expect(screen.getByText('After line manager')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Approve request' })).toBeInTheDocument();
    expect(screen.getByText('Annual leave left')).toBeInTheDocument();
  });

  it('explains who decides when I cannot, and handles review', async () => {
    mockApi({
      '/leave/requests/r1': detail({
        canDecide: false,
        status: 'REJECTED',
        statusText: 'Rejected',
        reviewState: 'REQUESTED',
        canKeepOrReopen: true,
        finalNote: 'Busy.',
      }),
      'POST /leave/requests/r1/reopen': item(),
      '/leave/team-calendar': [],
    });
    page();
    expect(
      await screen.findByText('The employee asked for a review of this decision.'),
    ).toBeInTheDocument();
    expect(screen.getByText('Approver note')).toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Reopen request' }));
    expect(await screen.findByText('Request reopened for a decision')).toBeInTheDocument();
  });

  it('shows the API message when Keep rejected fails', async () => {
    mockApi({
      '/leave/requests/r1': detail({
        canDecide: false,
        status: 'REJECTED',
        statusText: 'Rejected',
        reviewState: 'REQUESTED',
        canKeepOrReopen: true,
      }),
      '/leave/team-calendar': [],
    });
    page();
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Keep rejected' }));
    expect(await screen.findByText('Not found.')).toBeInTheDocument();
    expect(screen.queryByText('Decision kept, review closed')).not.toBeInTheDocument();
  });

  it('says "Request not found" for a 404', async () => {
    mockApi({});
    page('/team/missing');
    expect(await screen.findByText('Request not found')).toBeInTheDocument();
  });
});

describe('Handover confirmation (handBox, leave.js)', () => {
  it('stops the line manager until the handover is ticked', async () => {
    mockApi({ '/leave/requests/r1': detail(), '/leave/team-calendar': [] });
    renderWithApp(
      <Routes>
        <Route path="/team/:requestId" element={<LeaveRequestPage />} />
      </Routes>,
      { path: '/team/r1', user: makeUser({ id: 'u-lead', leadsDepartmentId: 'd-design' }) },
    );
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Approve request' }));
    const box = screen.getByRole('checkbox', {
      name: 'I confirm that Employee Person has handed over all their work',
    });
    expect(box).toHaveFocus();
    expect(box).toHaveAccessibleDescription('Confirm the handover before you approve.');
    expect(screen.getByTestId('location')).not.toHaveTextContent('approve');
    await user.click(box);
    await user.click(screen.getByRole('button', { name: 'Approve request' }));
    expect(screen.getByTestId('location')).toHaveTextContent('/team/r1?d=approve');
    expect(handoverStore.get()).toBe('r1');
  });

  it('shows who confirmed it', async () => {
    mockApi({
      '/leave/requests/r1': detail({
        canDecide: false,
        handoverCheck: {
          show: true,
          confirmedByName: 'Lead Person',
          confirmedOn: '2026-12-02',
          note: null,
        },
      }),
      '/leave/team-calendar': [],
    });
    renderWithApp(
      <Routes>
        <Route path="/team/:requestId" element={<LeaveRequestPage />} />
      </Routes>,
      { path: '/team/r1', user: makeUser({ role: 'HR' }) },
    );
    expect(await screen.findByText('Line manager acknowledgement')).toBeInTheDocument();
    expect(screen.getByText('Lead Person, line manager, Dec 2, 2026')).toBeInTheDocument();
  });
});

describe('Approve / reject (screens.js:144-152)', () => {
  const dialog = (d: 'approve' | 'reject', over = {}) => {
    const calls = mockApi({
      '/leave/requests/r1': detail(over),
      'POST /leave/requests/r1/approve': item(),
      'POST /leave/requests/r1/reject': item(),
    });
    const onClose = vi.fn();
    handoverStore.set('r1');
    renderWithApp(
      <DecideLeaveDialog d={d} params={new URLSearchParams({ d })} onClose={onClose} />,
      { path: `/team/r1?d=${d}` },
    );
    return { calls, onClose };
  };

  it('asks for an exception reason when checks are open', async () => {
    const { calls, onClose } = dialog('approve', {
      approveNeedsReason: true,
      approveReasonHelp: '1 policy check needs a recorded reason.',
      clashNames: ['Other Person'],
    });
    expect(
      await screen.findByText(
        'Team calendar checked now: Other Person already approved on these dates.',
      ),
    ).toBeInTheDocument();
    expect(screen.getByText('After you approve, HR makes the final decision.')).toBeInTheDocument();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Approve request' }));
    expect(screen.getByLabelText('Exception reason')).toHaveAccessibleDescription(
      'This field is required.',
    );
    await user.type(screen.getByLabelText('Exception reason'), 'Agreed in planning.');
    await user.click(screen.getByRole('button', { name: 'Approve request' }));
    expect(await screen.findByText('Approved and sent to HR')).toBeInTheDocument();
    expect(calls.find((c) => c.path.endsWith('/approve'))?.body).toEqual({
      note: 'Agreed in planning.',
      handoverConfirmed: true,
    });
    expect(onClose).toHaveBeenCalled();
  });

  it('rejects with a reason', async () => {
    const { calls } = dialog('reject');
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText('Reason'), 'Launch week.');
    await user.click(screen.getByRole('button', { name: 'Reject request' }));
    expect(await screen.findByText('Leave rejected')).toBeInTheDocument();
    expect(calls.find((c) => c.path.endsWith('/reject'))?.body).toEqual({ reason: 'Launch week.' });
  });
});

describe('Mark as exception (leave.js:132-135)', () => {
  it('needs a reason and posts it', async () => {
    const policy = {
      state: 'BROKE' as const,
      breaks: ['Applied 2 days before. Policy asks for 21 days.'],
      exceptionNote: null,
      exceptionEvidence: null,
      canExcuse: true,
    };
    const calls = mockApi({
      '/leave/requests/r1': detail({ policy }),
      'POST /leave/requests/r1/excuse': item(),
    });
    renderWithApp(
      <ExcuseDialog
        d="excuse"
        params={new URLSearchParams({ d: 'excuse', id: 'r1' })}
        onClose={vi.fn()}
      />,
      { user: makeUser({ role: 'HR' }) },
    );
    const dlg = await screen.findByRole('dialog', { name: 'Mark as exception?' });
    expect(
      within(dlg).getByText('Employee Person, annual leave, Dec 21 to Dec 22, 2026.'),
    ).toBeInTheDocument();
    const user = userEvent.setup();
    await user.click(within(dlg).getByRole('button', { name: 'Mark as exception' }));
    expect(within(dlg).getByLabelText('Reason')).toHaveAccessibleDescription(
      'This field is required.',
    );
    await user.type(within(dlg).getByLabelText('Reason'), 'Record error.');
    await user.click(within(dlg).getByRole('button', { name: 'Mark as exception' }));
    expect(await screen.findByText('Marked as exception')).toBeInTheDocument();
    expect(calls.find((c) => c.path.endsWith('/excuse'))?.body).toEqual({
      reason: 'Record error.',
      evidenceFileId: null,
    });
  });
});

describe('Leave rules (rules.js:38-73)', () => {
  it('validates, says when nothing changed, and saves after the confirm', async () => {
    const calls = mockApi({
      '/leave/rules': RULES,
      'PUT /leave/rules': (b: unknown) => ({ ...RULES, ...(b as object), version: 2 }),
    });
    renderWithApp(<LeaveRulesPage />, { path: '/team/rules', user: makeUser({ role: 'HR' }) });
    const user = userEvent.setup();
    const save = await screen.findByRole('button', { name: 'Save rules' });
    expect(screen.getByText('1 person')).toBeInTheDocument();
    expect(screen.getByText('0 people')).toBeInTheDocument();
    expect(screen.getByText('Only people HR adds (1)')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Edit Annual leave' })).toHaveAttribute(
      'href',
      '/team/rules?d=cat&id=ANNUAL',
    );
    expect(screen.queryByRole('button', { name: 'Turn off Annual leave' })).toBeNull();

    await user.click(save);
    expect(await screen.findByText('Nothing has changed')).toBeInTheDocument();

    const month = screen.getByLabelText('Casual leave in a month in days');
    await user.clear(month);
    await user.type(month, '2.25');
    await user.click(save);
    expect(month).toHaveAccessibleDescription('Enter 0 to 365, in half day steps.');

    await user.clear(month);
    await user.type(month, '2.5');
    await user.click(screen.getByRole('button', { name: 'Add note' }));
    await user.type(screen.getByLabelText('Note 2'), 'Plan ahead.');
    await user.click(save);
    expect(
      await screen.findByText(
        'Casual leave in a month: 2 to 2.5. Good to know notes change. Leave balances update now. Leave that is already decided does not change.',
      ),
    ).toBeInTheDocument();
    await user.click(
      within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Save rules' }),
    );
    await waitFor(() => {
      expect(calls.some((c) => c.method === 'PUT')).toBe(true);
    });
    expect(calls.find((c) => c.method === 'PUT')?.body).toMatchObject({
      rules: { maxCasualPerMonth: 2.5 },
      notes: ['Check with your team if someone is already on leave on your dates.', 'Plan ahead.'],
    });
    expect(await screen.findByText('Leave rules saved')).toBeInTheDocument();
  });
});

describe('Leave balances and categories (entitle.js)', () => {
  const row = {
    type: 'ANNUAL',
    name: 'Annual',
    carried: 0,
    total: 14,
    used: 3,
    booked: 1,
    pending: 0,
    left: 10,
    over: 0,
  };
  const balances: LeaveBalancesResponse = {
    year: 2026,
    categories: RULES.categories,
    people: [
      {
        person: person(),
        balances: [row],
        events: [{ type: 'PATERNITY', name: 'Paternity', days: 7, used: 0 }],
        canAdjust: true,
      },
      {
        person: person({ id: 'u-new', fullName: 'New Person', departmentName: 'Sales' }),
        balances: [],
        events: [],
        canAdjust: true,
      },
    ],
    changes: [
      {
        id: 'c1',
        person: person(),
        type: 'ANNUAL',
        name: 'Annual',
        before: 14,
        after: 16,
        startsOn: '2027-01-01',
        reason: 'Worked two Saturdays.',
        changedByName: 'Hana Hr',
        changedOn: '2026-12-01',
        state: 'SCHEDULED',
        canRemove: true,
      },
    ],
  };
  const one: PersonBalance = {
    person: person(),
    year: 2026,
    balances: [{ ...row, own: 0, nextYear: 15, next: null }],
    events: [],
    changes: [],
    canAdjust: true,
    note: null,
    usable: ['Annual'],
    choices: [],
  };
  const hr = makeUser({ role: 'HR' });

  it('lists everyone, filters by category and removes a planned change', async () => {
    const calls = mockApi({
      '/leave/balances': balances,
      'DELETE /leave/adjustments/c1': { ok: true },
    });
    renderWithApp(<LeaveBalancesPage />, { path: '/team/balances', user: hr });
    expect(await screen.findByText('4 used of 14')).toBeInTheDocument();
    expect(screen.getByText('Not eligible yet')).toBeInTheDocument();
    expect(
      screen.getByText('Showing 2 of 2 employees. Balances are for 2026.'),
    ).toBeInTheDocument();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /^Leave category/ }));
    await user.click(screen.getByRole('option', { name: 'Paternity leave' }));
    expect(await screen.findByText(/Showing 1 of 2 employees/)).toBeInTheDocument();
    expect(screen.getAllByText('7 days each time')).toHaveLength(2);

    await user.click(screen.getByRole('button', { name: 'Remove' }));
    expect(
      screen.getByText(
        'Employee Person keeps 14 days of annual leave. The change stays in the history as removed.',
      ),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Remove change' }));
    expect(await screen.findByText('Scheduled change removed')).toBeInTheDocument();
    expect(calls.some((c) => c.method === 'DELETE')).toBe(true);
  });

  it('previews and saves a change to one person', async () => {
    const calls = mockApi({
      '/leave/balances/u-employee': one,
      'POST /leave/balances/u-employee/adjustments': one,
    });
    const onClose = vi.fn();
    renderWithApp(
      <AdjustBalanceDialog
        d="ladj"
        params={new URLSearchParams({ d: 'ladj', id: 'u-employee' })}
        onClose={onClose}
      />,
      { path: '/team/balances', user: hr },
    );
    const user = userEvent.setup();
    const days = await screen.findByLabelText('Allocated days in days');
    expect(days).toHaveValue(14);
    await user.clear(days);
    await user.type(days, '16');
    expect(
      screen.getByText('Increase of 2 days: 14 to 16 days. Remaining goes from 10 to 12 days.'),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Review change' }));
    expect(screen.getByLabelText('Reason')).toHaveAccessibleDescription('This field is required.');
    await user.type(screen.getByLabelText('Reason'), 'Extra work.');
    await user.click(screen.getByRole('button', { name: 'Review change' }));
    expect(
      await screen.findByText(
        'Employee Person, annual leave: 14 to 16 days. Starts now. Employee gets an Inbox message with the reason.',
      ),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Save change' }));
    expect(await screen.findByText('Leave balance updated')).toBeInTheDocument();
    expect(calls.find((c) => c.method === 'POST')?.body).toEqual({
      type: 'ANNUAL',
      total: 16,
      startsOn: null,
      reason: 'Extra work.',
    });
    expect(onClose).toHaveBeenCalled();
  });

  it('adds a category after a check of the values', async () => {
    const calls = mockApi({ '/leave/rules': RULES, 'POST /leave/categories': RULES });
    renderWithApp(
      <CategoryDialog d="cat" params={new URLSearchParams({ d: 'cat' })} onClose={vi.fn()} />,
      { path: '/team/rules', user: hr },
    );
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Review change' }));
    expect(screen.getByLabelText('Name')).toHaveAccessibleDescription('This field is required.');
    await user.type(screen.getByLabelText('Name'), 'Study leave');
    await user.type(screen.getByLabelText('Allocated days in days'), '5');
    await user.click(screen.getByRole('button', { name: 'Review change' }));
    expect(
      await screen.findByText(
        'New category: study leave, 5 days every year. Starts now. Balances update for everyone it applies to. They get an Inbox message.',
      ),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Add category' }));
    expect(await screen.findByText('Study leave added')).toBeInTheDocument();
    expect(calls.find((c) => c.method === 'POST')?.body).toMatchObject({
      name: 'Study',
      days: 5,
      per: 'YEAR',
      count: 'WORK',
      employmentTypes: ['FULL_TIME'],
      startsOn: null,
    });
  });

  it('sets who can use a category only HR gives', async () => {
    const calls = mockApi({
      '/leave/balances': balances,
      'PUT /leave/categories/PATERNITY/people': { changed: 1 },
    });
    renderWithApp(
      <CategoryPeopleDialog
        d="catppl"
        params={new URLSearchParams({ d: 'catppl', id: 'PATERNITY' })}
        onClose={vi.fn()}
      />,
      { path: '/team/rules', user: hr },
    );
    const user = userEvent.setup();
    expect(await screen.findByRole('checkbox', { name: /Employee Person/ })).toBeChecked();
    await user.click(screen.getByRole('checkbox', { name: /New Person/ }));
    await user.click(screen.getByRole('button', { name: 'Save people' }));
    expect(await screen.findByText('Paternity leave updated for 1 person')).toBeInTheDocument();
    expect(calls.find((c) => c.method === 'PUT')?.body).toEqual({
      userIds: ['u-employee', 'u-new'],
    });
  });
});

describe('sickTag (ui.js:79)', () => {
  it('tags other leave taken for sickness, not sick leave itself', () => {
    const { container, rerender } = render(<SickTag r={{ type: 'CASUAL', urgency: 'SICKNESS' }} />);
    expect(container.querySelector('.stag')).toHaveTextContent('Taken as sick leave');
    rerender(<SickTag r={{ type: 'SICK', urgency: 'SICKNESS' }} />);
    expect(container).toBeEmptyDOMElement();
  });
});
