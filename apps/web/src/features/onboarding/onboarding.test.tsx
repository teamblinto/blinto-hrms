import type {
  HrProgress,
  InformationState,
  MyInformation,
  OnboardingBoard,
  OnboardingSetup,
  OnboardingTask,
  PersonInformation,
  PersonOnboarding,
  TeamInfo,
} from '@repo/types';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { DialogHost } from '@/app/dialog-host';
import { AppRoutes } from '@/app/routes';
import { makeUser, renderWithApp } from '@/lib/test-utils';

import { mockApi, ref } from '../people/test-api';
import { InformationCard } from './information-parts';
import { InformationNotice } from './my-information';
import OnboardingPage from './onboarding-page';

afterEach(() => {
  vi.unstubAllGlobals();
});

const ana = ref({ id: 'u-ana', fullName: 'Ana Person' });
const hr = makeUser({ id: 'u-hr', fullName: 'Hana Hr', role: 'HR' });
const NOTHING: InformationState = {
  status: 'MISSING',
  sentOn: null,
  askedNote: null,
  askedOn: null,
  approvedByName: null,
  approvedOn: null,
  remindedOn: null,
};
const FIELDS = {
  phone: '+880 1700 000001',
  bloodGroup: 'B+',
  birthDate: '1998-04-08',
  address: 'House 4, Dhanmondi, Dhaka',
  emergencyPhone: '+880 1800 000001',
  relation: 'Mother',
};
const SENT: MyInformation = {
  ...NOTHING,
  status: 'CHECK',
  sentOn: '2026-12-01',
  phone: FIELDS.phone,
  fields: FIELDS,
};
const EMPTY: MyInformation = { ...NOTHING, phone: null, fields: null };
const TEAM: TeamInfo = {
  departmentName: 'Design',
  jobTitle: 'Designer',
  managerName: 'Lena Lead',
  hrName: 'Hana Hr',
  hrDepartmentName: 'People & Culture',
};
const task = (over: Partial<OnboardingTask> = {}): OnboardingTask => ({
  id: 't1',
  title: 'Attendance Policy',
  typeId: 'read',
  kind: 'READ',
  note: 'How we clock in.\nhttps://sop.example.test/sop/attendance-policy',
  builtin: null,
  free: false,
  dueOn: '2026-12-02',
  phase: 0,
  state: 'PENDING',
  doneOn: null,
  doneByName: null,
  givenOn: '2026-12-01',
  givenByName: 'Hana Hr',
  followedUpOn: null,
  ...over,
});
const team = task({ id: 't2', title: 'Your team', note: null, builtin: 'TEAM' });
const cake = task({
  id: 't3',
  title: 'Cake',
  typeId: 'todo',
  kind: 'TODO',
  note: null,
  free: true,
});
const board = (over: Partial<OnboardingBoard> = {}): OnboardingBoard => ({
  person: ana,
  startsOn: '2026-12-02',
  templateName: 'First day information',
  givenOn: '2026-12-01',
  givenByName: 'Hana Hr',
  information: SENT,
  tasks: [task(), team, cake],
  done: 0,
  total: 4,
  completedOn: null,
  ...over,
});
const hrList = (over: Partial<HrProgress> = {}): HrProgress => ({
  person: ana,
  startsOn: '2026-12-02',
  checklistId: 'l1',
  checklistName: 'General HR checklist',
  items: [
    { id: 'h1', title: 'Desk is ready', phase: 0, doneOn: '2026-12-01', doneByName: 'Hana Hr' },
    { id: 'h2', title: 'Collect the NID copy', phase: 1, doneOn: null, doneByName: null },
  ],
  ...over,
});
const onboarding = (over: Partial<PersonOnboarding> = {}): PersonOnboarding => ({
  board: board(),
  hr: hrList(),
  waiting: { left: 2, onlyRead: true, empty: false },
  team: TEAM,
  checklists: [{ id: 'l1', name: 'General HR checklist' }],
  ...over,
});
const setup: OnboardingSetup = {
  templates: [
    {
      id: 'tp1',
      name: 'First day information',
      departmentId: null,
      departmentName: null,
      jobTitle: null,
      active: 1,
      tasks: [
        {
          id: 'k1',
          title: 'Attendance Policy',
          typeId: 'read',
          typeName: 'Read documents',
          kind: 'READ',
          note: 'https://sop.example.test/sop/attendance-policy',
          builtin: null,
          free: false,
          dueDays: 0,
        },
      ],
    },
  ],
  types: [
    { id: 'todo', name: 'To do', kind: 'TODO', uses: 1 },
    { id: 'read', name: 'Read documents', kind: 'READ', uses: 4 },
  ],
  checklists: [
    {
      id: 'l1',
      name: 'General HR checklist',
      departmentId: null,
      departmentName: null,
      jobTitle: null,
      general: true,
      inProgress: 1,
      items: [{ id: 'i1', title: 'Desk is ready', phase: 0 }],
    },
  ],
  jobTitles: ['Designer'],
};
const personInfo = (over: Partial<PersonInformation> = {}): PersonInformation => ({
  ...SENT,
  person: ana,
  locked: true,
  canCheck: true,
  canRemind: false,
  ...over,
});
const at = () => screen.getByTestId('location').textContent;
const fresh = makeUser({ id: 'u-ana', fullName: 'Ana Person' });

describe('the first day (info.js, sop.js)', () => {
  it('locks every page until the information is saved, then checks and sends it', async () => {
    const calls = mockApi({
      '/me/information': EMPTY,
      '/me/onboarding': { board: board({ information: NOTHING }), team: TEAM },
      'PUT /me/information': SENT,
    });
    renderWithApp(<AppRoutes />, { user: fresh, gate: 'INFORMATION', path: '/leaves' });
    const user = userEvent.setup();
    expect(
      await screen.findByRole('heading', { name: 'Welcome to Blinto, Ana' }),
    ).toBeInTheDocument();
    expect(at()).toBe('/information');
    expect(screen.getByText(/Then you read the SOPs from HR, and the HRMS opens/)).toBeVisible();
    const nav = screen.getByRole('navigation', { name: 'Main' });
    expect(within(nav).queryAllByRole('link')).toHaveLength(0);
    expect(nav).toHaveTextContent('My Leave, locked until you save your information');
    expect(screen.queryByRole('navigation', { name: 'Quick actions' })).not.toBeInTheDocument();
    // The server refuses these until the HRMS is open.
    expect(calls.some((c) => c.path === '/nav-counts' || c.path === '/notifications')).toBe(false);

    const save = screen.getByRole('button', { name: 'Save and continue' });
    await user.click(save);
    expect(await screen.findAllByText('This field is required.')).toHaveLength(6);
    const pick = async (name: RegExp, option: string) => {
      await user.click(screen.getByRole('button', { name }));
      await user.click(await screen.findByRole('option', { name: option }));
    };
    await user.type(screen.getByLabelText('Phone number'), '01700 000001');
    await user.type(screen.getByLabelText('Emergency phone number'), '+880 1700-000001');
    await user.type(screen.getByLabelText('Address'), FIELDS.address);
    await pick(/^Blood group:/, 'B+');
    await pick(/^Day of birth:/, '30');
    await pick(/^Month of birth:/, 'February');
    await pick(/^Year of birth:/, '1998');
    await pick(/^Relation with this person:/, 'Mother');
    await user.click(save);
    expect(await screen.findByText('Use a different number from your own.')).toBeInTheDocument();
    await user.clear(screen.getByLabelText('Emergency phone number'));
    await user.type(screen.getByLabelText('Emergency phone number'), FIELDS.emergencyPhone);
    await user.click(save);
    expect(await screen.findByText("February 1998 doesn't have 30 days.")).toBeInTheDocument();
    expect(calls.some((c) => c.method === 'PUT')).toBe(false);
    await pick(/^Day of birth:/, '8');
    await pick(/^Month of birth:/, 'April');
    await user.click(save);
    await waitFor(() => {
      expect(calls.find((c) => c.method === 'PUT')?.body).toEqual({
        ...FIELDS,
        phone: '01700 000001',
      });
    });
    expect(
      await screen.findByText('Information saved. Now read the SOPs from HR.'),
    ).toBeInTheDocument();
  });

  it('shows one document at a time and opens the HRMS after the last one', async () => {
    const calls = mockApi({
      '/me/onboarding': { board: board(), team: TEAM },
      'POST /me/onboarding/tasks/t1/done': {
        board: board({ tasks: [task({ state: 'DONE', doneOn: '2026-12-02' }), team, cake] }),
        team: TEAM,
      },
    });
    renderWithApp(<AppRoutes />, { user: fresh, gate: 'READING', path: '/dashboard' });
    const user = userEvent.setup();
    expect(
      await screen.findByRole('heading', { name: 'Good to have you here, Ana' }),
    ).toBeInTheDocument();
    expect(at()).toBe('/reading');
    expect(
      screen.getByText(/You join as Designer in Design, and your line manager is Lena Lead/),
    ).toBeVisible();
    // The cake does not hold up the HRMS, so it is not in this list.
    expect(screen.queryByText('Cake')).not.toBeInTheDocument();
    expect(screen.getByText('0 of 2 read')).toBeInTheDocument();
    const link = screen.getByRole('link', { name: /Attendance Policy/ });
    expect(link).toHaveAttribute('href', 'https://sop.example.test/sop/attendance-policy');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');

    await user.click(screen.getByRole('button', { name: /^Your team/ }));
    expect(screen.getByText(/ask Hana Hr in People & Culture/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /^Attendance Policy/ }));
    await user.click(screen.getByRole('button', { name: 'I have read this, next: Your team' }));
    await waitFor(() => {
      expect(calls.some((c) => c.path === '/me/onboarding/tasks/t1/done')).toBe(true);
    });
    expect(await screen.findByText('Marked as read')).toBeInTheDocument();
  });

  it('waits for HR when the checklist is empty, and closes both pages afterwards', async () => {
    mockApi({ '/me/onboarding': { board: board({ tasks: [], total: 1 }), team: TEAM } });
    const { unmount } = renderWithApp(<AppRoutes />, { user: fresh, gate: 'READING', path: '/' });
    expect(await screen.findByText('Waiting for HR')).toBeInTheDocument();
    unmount();
    renderWithApp(<AppRoutes />, { user: fresh, path: '/reading' });
    await waitFor(() => {
      expect(at()).toBe('/dashboard');
    });
  });

  it('reminds current staff on the dashboard without locking anything', async () => {
    mockApi({ '/me/information': EMPTY });
    const { unmount } = renderWithApp(<InformationNotice />, { user: fresh });
    expect(await screen.findByText('Fill in your information.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Fill in' })).toHaveAttribute(
      'href',
      '/profile?at=info',
    );
    unmount();
    mockApi({ '/me/information': { ...SENT, status: 'AGAIN', askedNote: 'Add the area.' } });
    renderWithApp(<InformationNotice />, { user: fresh });
    expect(await screen.findByText('Add the area.')).toBeInTheDocument();
  });
});

describe('HR (onboarding.js, hrlist.js)', () => {
  it('lists what to check and ticks its own checklist', async () => {
    const calls = mockApi({
      '/onboarding': {
        toCheck: [{ person: ana, sentOn: '2026-12-01', done: 1, total: 4 }],
        hr: [hrList()],
        checklists: [{ id: 'l1', name: 'General HR checklist' }],
      },
      'PUT /onboarding/hr-items/h2': hrList({
        items: hrList().items.map((x) => ({ ...x, doneOn: '2026-12-02', doneByName: 'Hana Hr' })),
      }),
    });
    renderWithApp(<OnboardingPage />, { user: hr, path: '/onboarding' });
    const user = userEvent.setup();
    expect(
      await screen.findByRole('link', { name: 'Check Employee information from Ana Person' }),
    ).toHaveAttribute('href', '/onboarding/u-ana');
    expect(screen.getByText('1 of 4')).toBeInTheDocument();
    const first = screen.getByRole('group', { name: 'First day' });
    await user.click(within(first).getByRole('checkbox', { name: 'Collect the NID copy' }));
    await waitFor(() => {
      expect(calls.find((c) => c.method === 'PUT')?.body).toEqual({ done: true });
    });
    expect(await screen.findByText('HR checklist completed for Ana Person')).toBeInTheDocument();
  });

  it("shows one person's checklist, and why they are locked out", async () => {
    const calls = mockApi({
      '/onboarding/people/u-ana': onboarding(),
      '/people/u-ana/information': personInfo(),
      'POST /onboarding/tasks/t1/follow-up': onboarding(),
      'PUT /onboarding/tasks/t3/done': onboarding(),
      'DELETE /onboarding/tasks/t2': onboarding(),
      'POST /people/u-ana/information/ask-again': personInfo({ canCheck: false, status: 'AGAIN' }),
    });
    renderWithApp(<AppRoutes />, { user: hr, path: '/onboarding/u-ana' });
    const user = userEvent.setup();
    expect(await screen.findByText(/Ana Person has 2 SOPs left to read/)).toBeInTheDocument();
    const wrote = (method: string, path: string) =>
      waitFor(() => {
        expect(calls.some((c) => c.method === method && c.path === path)).toBe(true);
      });

    await user.click(
      screen.getByRole('button', { name: 'Follow up with Ana Person about Attendance Policy' }),
    );
    expect(
      await screen.findByText(/gets an Inbox message: "Attendance Policy" is due on Dec 2, 2026/),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Send follow-up' }));
    await wrote('POST', '/onboarding/tasks/t1/follow-up');

    await user.click(screen.getByRole('button', { name: 'Mark done: Cake' }));
    await wrote('PUT', '/onboarding/tasks/t3/done');

    const more = screen.getByRole('button', { name: 'More actions for Your team' });
    await user.click(more);
    expect(screen.getAllByRole('menuitem').map((x) => x.textContent)).toEqual([
      'View',
      'Mark done',
      'Edit task',
      'Remove task',
    ]);
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('menuitem')).not.toBeInTheDocument();
    expect(more).toHaveFocus();
    await user.click(more);
    await user.click(screen.getByRole('menuitem', { name: 'Remove task' }));
    await user.click(await screen.findByRole('button', { name: 'Remove task' }));
    await wrote('DELETE', '/onboarding/tasks/t2');

    await user.click(
      await screen.findByRole('link', { name: 'Check the information of Ana Person' }),
    );
    const dialog = await screen.findByRole('dialog', { name: 'Employee information' });
    expect(dialog).toHaveTextContent('Apr 8, 1998');
    await user.click(within(dialog).getByRole('link', { name: 'Ask again' }));
    await user.click(await screen.findByRole('button', { name: 'Send request' }));
    expect(await screen.findByText('This field is required.')).toBeInTheDocument();
    await user.type(screen.getByLabelText('What needs to change'), 'Add the area.');
    await user.click(screen.getByRole('button', { name: 'Send request' }));
    await wrote('POST', '/people/u-ana/information/ask-again');
    expect(calls.find((c) => c.path.endsWith('/ask-again'))?.body).toEqual({
      note: 'Add the area.',
    });
  });

  it('shows personal information only when the server allows it', async () => {
    const calls = mockApi({
      '/people/u-ana/information': personInfo(),
      'POST /people/u-ana/information/approve': personInfo({ canCheck: false, status: 'DONE' }),
    });
    const { unmount } = renderWithApp(<InformationCard userId="u-ana" />, { user: hr });
    expect(await screen.findByText('House 4, Dhanmondi, Dhaka')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Approve' }));
    expect(await screen.findByText('Information approved')).toBeInTheDocument();
    expect(calls.some((c) => c.path === '/people/u-ana/information/approve')).toBe(true);
    unmount();
    mockApi({ '/people/u-ana/information': [403, { statusCode: 403, code: 'FORBIDDEN' }] });
    renderWithApp(<InformationCard userId="u-ana" />, { user: hr });
    await waitFor(() => {
      expect(fetch).toHaveBeenCalled();
    });
    expect(screen.queryByText('Personal information')).not.toBeInTheDocument();
  });

  it('adds a task to a template and edits the types in the same window', async () => {
    const calls = mockApi({
      '/onboarding/setup': setup,
      'POST /onboarding/templates/tp1/tasks': setup,
      'PUT /onboarding/task-types': setup,
    });
    renderWithApp(<DialogHost />, {
      user: hr,
      path: '/onboarding/templates/tp1?d=otask&id=tpl-tp1',
    });
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText('Document name'), 'Our handbook');
    await user.click(screen.getByRole('button', { name: 'Add task' }));
    expect(await screen.findByText('Add a link here.')).toBeInTheDocument();
    await user.type(
      screen.getByLabelText('Instructions'),
      'Read it. https://sop.example.test/sop/our-handbook',
    );
    expect(screen.getByRole('link', { name: /Our Handbook/ })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Edit types' }));
    const types = await screen.findByRole('dialog', { name: 'Task types' });
    expect(within(types).getByRole('button', { name: 'Remove To do' })).toBeDisabled();
    await user.click(within(types).getByRole('button', { name: 'Add type' }));
    await user.click(within(types).getByRole('button', { name: 'Save types' }));
    expect(await within(types).findByText('Enter a name for this type.')).toBeInTheDocument();
    await user.type(within(types).getAllByLabelText('Type name')[2]!, 'Watch a video');
    await user.click(within(types).getByRole('button', { name: 'Save types' }));
    await waitFor(() => {
      expect(calls.find((c) => c.path === '/onboarding/task-types')?.body).toEqual({
        types: [
          { id: 'todo', name: 'To do', kind: 'TODO' },
          { id: 'read', name: 'Read documents', kind: 'READ' },
          { id: null, name: 'Watch a video', kind: 'TODO' },
        ],
      });
    });
    // What HR had filled in is still there.
    expect(await screen.findByLabelText('Document name')).toHaveValue('Our handbook');
    await user.click(screen.getByRole('button', { name: 'Add task' }));
    await waitFor(() => {
      expect(calls.find((c) => c.path.endsWith('/tasks'))?.body).toEqual({
        title: 'Our handbook',
        typeId: 'read',
        note: 'Read it. https://sop.example.test/sop/our-handbook',
        dueDays: 0,
      });
    });
  });

  it('makes an HR checklist from a copy of the general one', async () => {
    const calls = mockApi({
      '/onboarding/setup': setup,
      '/departments': [{ id: 'd-design', name: 'Design', lead: null }],
      'POST /onboarding/hr-checklists': setup,
    });
    renderWithApp(<DialogHost />, { user: hr, path: '/onboarding?tab=tpl&d=hrlist' });
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText('Checklist name'), 'Designers');
    await user.click(screen.getByRole('button', { name: 'Create checklist' }));
    expect(
      await screen.findByText('Choose a department or enter a job title.'),
    ).toBeInTheDocument();
    await user.type(screen.getByLabelText(/^Job title/), 'Designer');
    await user.click(screen.getByRole('button', { name: 'Add item' }));
    const items = screen.getAllByLabelText('What HR does');
    expect(items[1]).toHaveFocus();
    await user.type(items[1]!, 'desk is READY');
    await user.click(screen.getByRole('button', { name: 'Create checklist' }));
    expect(await screen.findByText('This item is already in the list.')).toBeInTheDocument();
    await user.clear(items[1]!);
    await user.type(items[1]!, 'Order a tablet');
    await user.click(screen.getByRole('button', { name: 'Create checklist' }));
    await waitFor(() => {
      expect(calls.find((c) => c.method === 'POST')?.body).toEqual({
        name: 'Designers',
        departmentId: null,
        jobTitle: 'Designer',
        items: [
          { id: null, title: 'Desk is ready', phase: 0 },
          { id: null, title: 'Order a tablet', phase: 0 },
        ],
      });
    });
    expect(await screen.findByText('HR checklist created')).toBeInTheDocument();
  });

  it('shows templates and a template with its tasks', async () => {
    mockApi({ '/onboarding/setup': setup });
    const { unmount } = renderWithApp(<AppRoutes />, { user: hr, path: '/onboarding?tab=tpl' });
    expect(
      await screen.findByRole('link', { name: 'Edit tasks of First day information' }),
    ).toHaveAttribute('href', '/onboarding/templates/tp1');
    expect(screen.getAllByText('Everyone')).toHaveLength(2);
    // The general HR checklist always stays.
    expect(
      screen.queryByRole('button', { name: 'Delete General HR checklist' }),
    ).not.toBeInTheDocument();
    unmount();
    renderWithApp(<AppRoutes />, { user: hr, path: '/onboarding/templates/tp1' });
    expect(await screen.findByText('sop.example.test')).toBeInTheDocument();
    expect(screen.getByText('On the joining day')).toBeInTheDocument();
  });
});
