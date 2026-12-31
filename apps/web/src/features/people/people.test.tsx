import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { setClockBase } from '@/lib/clock';
import { makeUser, renderWithApp } from '@/lib/test-utils';

import DepartmentDialog from './department-dialog';
import DepartmentMembersDialog from './department-members-dialog';
import LeadDialog from './lead-dialog';
import MemberDetailPage from './member-detail-page';
import MemberFormPage from './member-form-page';
import OffboardDialog from './offboard-dialog';
import { filterMembers, monthSpan, trialNote, typeCount, typeHelp } from './people-text';
import TeamMembersPage from './team-members-page';
import { department, detail, member, mockApi, ref, rulesView } from './test-api';

beforeEach(() => {
  setClockBase('Asia/Dhaka', '2026-12-02T04:00:00Z'); // the fixtures' today
});

const hr = makeUser({ id: 'u-hr', role: 'HR', fullName: 'Hana Hr' });
const admin = makeUser({ id: 'u-admin', role: 'ADMIN', fullName: 'Adam Admin' });

const lead = ref({ id: 'u-lead', fullName: 'Lena Lead' });
const people = [
  member({ id: 'u-owner', fullName: 'Olga Owner', role: 'OWNER', canEdit: false }),
  member({
    id: 'u-tess',
    fullName: 'Tess Trial',
    jobTitle: 'Intern engineer',
    employmentType: 'INTERN',
    trialEndsOn: '2026-11-30',
    lineManager: lead,
  }),
  member({ id: 'u-walt', fullName: 'Walt Worker', jobTitle: 'Engineer', lineManager: lead }),
  member({
    id: 'u-fay',
    fullName: 'Fay Future',
    departmentName: 'Ops',
    joinedOn: '2027-01-04',
    employmentType: 'PROBATION',
    trialEndsOn: '2027-04-03',
    canEdit: false,
  }),
];

describe('people text', () => {
  it('filters by name + job title, department and type (the owner has no type)', () => {
    expect(filterMembers(people, { q: 'ENGINEER', dept: '', type: '' }).map((p) => p.id)).toEqual([
      'u-tess',
      'u-walt',
    ]);
    expect(filterMembers(people, { q: '', dept: 'Ops', type: '' })).toHaveLength(1);
    expect(filterMembers(people, { q: '', dept: '', type: 'FULL_TIME' }).map((p) => p.id)).toEqual([
      'u-walt',
    ]);
    expect(typeCount(people, 'FULL_TIME')).toBe(1);
  });

  it('writes the prototype help and notes', () => {
    expect(typeHelp('FULL_TIME', rulesView)).toBe(
      'Leave each year: 14 annual, 10 casual and 14 sick days.',
    );
    expect(typeHelp('INTERN', rulesView)).toBe(
      'Leave: 3 paid days in total until the end date, for an emergency or sickness.',
    );
    expect(trialNote({ employmentType: 'INTERN', trialEndsOn: '2026-11-30' }, '2026-12-02')).toBe(
      'Internship ended Nov 30, 2026.',
    );
    expect(trialNote({ employmentType: 'FULL_TIME', trialEndsOn: null }, '2026-12-02')).toBe('');
  });

  it('spans a month from joining to today', () => {
    expect(monthSpan('2026-10-15', '2026-12-02', '2026-10')).toEqual({
      first: '2026-10',
      last: '2026-12',
      start: '2026-10-15',
      end: '2026-10-31',
    });
    expect(monthSpan('2026-10-15', '2026-12-02', '2026-12')).toMatchObject({
      start: '2026-12-01',
      end: '2026-12-02',
    });
  });
});

describe('Team members', () => {
  const routes = {
    '/people': people,
    '/departments': [
      department({
        name: 'Design',
        lead,
        memberCount: 2,
        leadCandidates: [ref({ id: 'u-walt', fullName: 'Walt Worker' })],
      }),
      department({ id: 'd-ops', name: 'Ops' }),
    ],
  };

  it('shows pills, rows, Edit only where allowed, and filters', async () => {
    mockApi(routes);
    renderWithApp(<TeamMembersPage />, { user: hr, path: '/workforce' });
    const user = userEvent.setup();

    expect(await screen.findByText('Showing 4 of 4 team members')).toBeInTheDocument();
    const pills = document.querySelector('.pills')!;
    expect(pills).toHaveTextContent('Total4Full time1Probation1Intern1');
    expect(screen.getByRole('link', { name: 'Edit Walt Worker' })).toHaveAttribute(
      'href',
      '/workforce/u-walt/edit',
    );
    expect(screen.queryByRole('link', { name: 'Edit Olga Owner' })).not.toBeInTheDocument();
    const tess = screen.getByRole('link', { name: 'View Tess Trial' }).closest('tr')!;
    expect(tess).toHaveTextContent('Lena Lead');
    expect(tess).toHaveTextContent('InternEnded Nov 30, 2026');
    expect(screen.getByRole('link', { name: 'View Fay Future' }).closest('tr')).toHaveTextContent(
      'Starts Jan 4, 2027',
    );
    expect(screen.getByRole('link', { name: 'View Olga Owner' }).closest('tr')).toHaveTextContent(
      'Owner',
    );

    await user.type(screen.getByPlaceholderText('Search employees'), 'walt');
    expect(screen.getByText('Showing 1 of 4 team members')).toBeInTheDocument();
    await user.clear(screen.getByPlaceholderText('Search employees'));
    await user.type(screen.getByPlaceholderText('Search employees'), 'nobody');
    expect(screen.getByText('No matching team members')).toBeInTheDocument();
  });

  it('switches to the Departments tab, keeping focus on the pressed tab', async () => {
    mockApi(routes);
    renderWithApp(<TeamMembersPage />, { user: hr, path: '/workforce' });
    const user = userEvent.setup();

    expect(await screen.findByText('Showing 4 of 4 team members')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Add team member' })).toBeInTheDocument();
    expect(screen.queryByText('Department leads')).not.toBeInTheDocument();
    const tab = screen.getByRole('button', { name: 'Departments' });
    await user.click(tab);

    expect(await screen.findByText('Department leads')).toBeInTheDocument();
    expect(tab).toHaveAttribute('aria-pressed', 'true');
    expect(tab).toHaveFocus();
    expect(screen.getByRole('button', { name: 'Team members' })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    expect(document.querySelector('.pills')).toBeNull();
    expect(screen.queryByRole('link', { name: 'Add team member' })).not.toBeInTheDocument();
  });

  it('offers Change lead to Admin only; others see who assigns', async () => {
    mockApi(routes);
    const { unmount } = renderWithApp(<TeamMembersPage />, {
      user: admin,
      path: '/workforce?tab=depts',
    });
    expect(await screen.findByRole('link', { name: 'Change lead for Design' })).toHaveAttribute(
      'href',
      '/workforce?d=lead&id=d-design&tab=depts',
    );
    expect(screen.getByRole('link', { name: 'Members of Design' })).toHaveAttribute(
      'href',
      '/workforce?d=dmem&id=d-design&tab=depts',
    );
    expect(screen.getByRole('link', { name: 'Add department' })).toBeInTheDocument();
    expect(screen.getByText('No lead yet')).toBeInTheDocument();
    // The lead is not counted, like in the design.
    expect(screen.getByText('Lena Lead').closest('tr')).toHaveTextContent('2');
    unmount();

    renderWithApp(<TeamMembersPage />, { user: hr, path: '/workforce?tab=depts' });
    expect(await screen.findByText('Assigned by Admin or the Owner')).toBeInTheDocument();
    expect(screen.queryByText('Change lead')).not.toBeInTheDocument();
    expect(screen.queryByText('Add department')).not.toBeInTheDocument();
    expect(await screen.findByRole('link', { name: 'Members of Design' })).toBeInTheDocument();
  });

  it('assigns a lead from the dialog', async () => {
    const calls = mockApi({
      ...routes,
      '/departments': [
        department({
          lead,
          pendingManagerCount: 2,
          leadCandidates: [ref({ id: 'u-walt', fullName: 'Walt Worker' })],
        }),
      ],
      'PUT /departments/d-design/lead': department(),
    });
    let closed = false;
    renderWithApp(
      <LeadDialog
        d="lead"
        params={new URLSearchParams('id=d-design')}
        onClose={() => (closed = true)}
      />,
      { user: admin },
    );
    const user = userEvent.setup();

    expect(
      await screen.findByText(/2 leave requests are waiting for the line manager\./),
    ).toBeInTheDocument();
    // The dialog names the department it changes (people.js:52, `sub: d`).
    expect(within(screen.getByRole('dialog')).getByText('Design')).toBeInTheDocument();
    expect(screen.getByText('Lena Lead')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Assign lead' }));
    expect(screen.getByText('This field is required.')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /^New lead:/ }));
    await user.click(screen.getByRole('option', { name: 'Walt Worker' }));
    await user.click(screen.getByRole('button', { name: 'Assign lead' }));
    await waitFor(() => {
      expect(closed).toBe(true);
    });
    expect(calls.find((c) => c.method === 'PUT')?.body).toEqual({ userId: 'u-walt' });
    expect(await screen.findByText('Walt Worker now leads Design')).toBeInTheDocument();
  });

  it('renders nothing for HR', () => {
    mockApi(routes);
    const { container } = renderWithApp(
      <LeadDialog d="lead" params={new URLSearchParams('id=d-design')} onClose={() => undefined} />,
      { user: hr },
    );
    expect(container.querySelector('.dlg')).toBeNull();
  });
});

const form = (
  <Routes>
    <Route path="/workforce/new" element={<MemberFormPage />} />
    <Route path="/workforce/:id/edit" element={<MemberFormPage />} />
    <Route path="/workforce" element={<p>list</p>} />
  </Routes>
);

describe('Add / edit team member', () => {
  const base = {
    '/departments': [department({ lead })],
    '/leave/rules': rulesView,
    '/people/next-code': { code: 'BLT-0042' },
  };

  it('defaults to Probation, today and three months on, and validates', async () => {
    const calls = mockApi({
      ...base,
      'POST /people': [
        409,
        {
          statusCode: 409,
          code: 'EMAIL_TAKEN',
          message: 'Another team member uses this email.',
          details: { email: ['Another team member uses this email.'] },
        },
      ],
    });
    renderWithApp(form, { user: hr, path: '/workforce/new' });
    const user = userEvent.setup();

    expect(await screen.findByRole('radio', { name: 'Probation' })).toBeChecked();
    expect(screen.getByLabelText('Probation end date')).toHaveTextContent(/Mar(ch)? 1, 2027/);
    expect(screen.getByLabelText('Employee ID')).toHaveValue('BLT-0042');
    expect(
      await screen.findByText(
        'Leave: 3 paid days in total until the end date, for an emergency or sickness.',
      ),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Add team member' }));
    expect(screen.getByLabelText('Full name')).toHaveAccessibleDescription(
      'This field is required.',
    );
    expect(calls.some((c) => c.method === 'POST')).toBe(false);

    await user.type(screen.getByLabelText('Full name'), 'Nora New');
    await user.type(screen.getByLabelText('Work email'), 'not-an-email');
    await user.type(screen.getByLabelText('Job title'), 'Designer');
    await user.click(screen.getByRole('button', { name: /^Department:/ }));
    await user.click(screen.getByRole('option', { name: 'Design' }));
    expect(screen.getByText('Line manager: Lena Lead')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Add team member' }));
    expect(screen.getByLabelText('Work email')).toHaveAccessibleDescription(
      'Enter a valid email address.',
    );

    await user.clear(screen.getByLabelText('Work email'));
    await user.type(screen.getByLabelText('Work email'), 'Ana@Example.test');
    await user.click(screen.getByRole('button', { name: 'Add team member' }));
    expect(await screen.findByText('Another team member uses this email.')).toBeInTheDocument();
    expect(calls.find((c) => c.method === 'POST')?.body).toMatchObject({
      fullName: 'Nora New',
      email: 'ana@example.test',
      phone: null,
      onboardingTemplateId: null,
      hrChecklistId: null,
      employmentType: 'PROBATION',
      joinedOn: '2026-12-02',
      trialEndsOn: '2027-03-01',
    });

    // An ID nobody changed is left to the server, so two people adding at once don't clash.
    expect(calls.find((c) => c.method === 'POST')?.body).not.toHaveProperty('employeeCode');

    await user.click(screen.getByRole('radio', { name: 'Full time' }));
    expect(
      screen.getByText('Leave each year: 14 annual, 10 casual and 14 sick days.'),
    ).toBeInTheDocument();
  });

  it('offers the employee checklist and the HR checklist, and sends both choices', async () => {
    const calls = mockApi({
      ...base,
      '/onboarding/setup': {
        templates: [{ id: 't-sales', name: 'Sales start', tasks: [], active: 0 }],
        checklists: [
          { id: 'l-general', name: 'General HR checklist', general: true, items: [] },
          { id: 'l-sales', name: 'Sales HR', general: false, items: [] },
        ],
        types: [],
        jobTitles: [],
      },
      'POST /people': detail(),
    });
    renderWithApp(form, { user: hr, path: '/workforce/new' });
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText('Full name'), 'Nora New');
    await user.type(screen.getByLabelText('Work email'), 'nora@example.test');
    await user.type(screen.getByLabelText('Job title'), 'Seller');
    const pick = async (name: RegExp, option: string) => {
      await user.click(screen.getByRole('button', { name }));
      await user.click(await screen.findByRole('option', { name: option }));
    };
    await pick(/^Department:/, 'Design');
    expect(
      screen.getByRole('button', { name: 'HR checklist: Match department and job title' }),
    ).toBeInTheDocument();
    await pick(/^Employee checklist:/, 'Sales start');
    await pick(/^HR checklist:/, 'Sales HR');
    await user.click(screen.getByRole('button', { name: 'Add team member' }));
    await waitFor(() => {
      expect(calls.find((c) => c.method === 'POST')?.body).toMatchObject({
        onboardingTemplateId: 't-sales',
        hrChecklistId: 'l-sales',
      });
    });
  });

  it('locks your own employment and shows the last change', async () => {
    mockApi({
      ...base,
      '/people/u-hr': detail({
        id: 'u-hr',
        fullName: 'Hana Hr',
        role: 'HR',
        employmentLocked: true,
        lastEmploymentChange: {
          fromType: 'PROBATION',
          toType: 'FULL_TIME',
          changedByName: 'Adam Admin',
          effectiveOn: '2026-06-01',
        },
      }),
    });
    renderWithApp(form, { user: hr, path: '/workforce/u-hr/edit' });

    expect(
      await screen.findByText("You can't change your own employment. Admin can change it."),
    ).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Intern' })).toBeDisabled();
    expect(
      screen.getByText('Last changed by Adam Admin on Jun 1, 2026: Probation to Full time.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Hana Hr' })).toBeInTheDocument();
  });

  it('hides Employment for the owner, disables Department for a lead, and refuses non-editors', async () => {
    mockApi({
      ...base,
      '/people/u-owner': detail({
        id: 'u-owner',
        role: 'OWNER',
        isLead: true,
        departmentName: 'Design',
        employmentLocked: true,
      }),
      '/people/u-admin': detail({ id: 'u-admin', fullName: 'Adam Admin', canEdit: false }),
    });
    const { unmount } = renderWithApp(form, {
      user: makeUser({ role: 'OWNER' }),
      path: '/workforce/u-owner/edit',
    });
    expect(
      await screen.findByText('Leads Design. Assign a new lead before changing the department.'),
    ).toBeInTheDocument();
    expect(screen.queryByText('Employment type')).not.toBeInTheDocument();
    unmount();

    renderWithApp(form, { user: hr, path: '/workforce/u-admin/edit' });
    expect(
      await screen.findByRole('heading', { name: "You can't edit Adam Admin" }),
    ).toBeInTheDocument();
  });

  it('saves an edit and returns to the list', async () => {
    const calls = mockApi({
      ...base,
      '/people/u-walt': detail({ id: 'u-walt', fullName: 'Walt Worker' }),
      'PATCH /people/u-walt': detail({ id: 'u-walt' }),
    });
    renderWithApp(form, { user: hr, path: '/workforce/u-walt/edit' });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('radio', { name: 'Probation' }));
    expect(screen.getByText(/Changes from Full time when you save\./)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Save changes' }));

    expect(await screen.findByText('Changes saved')).toBeInTheDocument();
    expect(screen.getByTestId('location')).toHaveTextContent('/workforce');
    expect(calls.find((c) => c.method === 'PATCH')?.body).toMatchObject({
      employmentType: 'PROBATION',
      trialEndsOn: '2027-03-01',
    });
  });
});

describe('Member detail', () => {
  it('shows facts and the month leave, without withdrawn requests', async () => {
    mockApi({
      '/people/u-tess': detail({
        id: 'u-tess',
        fullName: 'Tess Trial',
        jobTitle: 'Intern engineer',
        employmentType: 'INTERN',
        joinedOn: '2026-10-01',
        lineManager: lead,
      }),
      '/leave/requests': [
        {
          id: 'r1',
          type: 'CASUAL',
          typeName: 'Casual',
          from: '2026-12-01',
          to: '2026-12-01',
          half: null,
          days: 1,
          status: 'PENDING_MANAGER',
          statusText: 'Pending manager',
        },
        {
          id: 'r2',
          type: 'SICK',
          from: '2026-12-02',
          to: '2026-12-02',
          half: null,
          days: 1,
          status: 'WITHDRAWN',
          statusText: 'Withdrawn',
        },
        {
          id: 'r3',
          type: 'ANNUAL',
          typeName: 'Annual',
          from: '2026-11-03',
          to: '2026-11-04',
          half: null,
          days: 2,
          status: 'APPROVED',
          statusText: 'Approved',
        },
      ],
    });
    renderWithApp(
      <Routes>
        <Route path="/workforce/:id" element={<MemberDetailPage />} />
      </Routes>,
      { user: hr, path: '/workforce/u-tess' },
    );

    expect(await screen.findByRole('heading', { name: 'Tess Trial' })).toBeInTheDocument();
    const facts = document.querySelector('.mfacts')!;
    expect(facts).toHaveTextContent(
      'DepartmentDesignLine managerLena LeadEmploymentInternEmployee IDBLT-0101AccessEmployeeJoinedOct 1, 2026',
    );
    const card = (await screen.findByRole('heading', { name: 'Leave in December' })).closest(
      'section',
    )!;
    expect(await within(card).findByText('Casual leave')).toBeInTheDocument();
    expect(within(card).queryByText('Sick leave')).not.toBeInTheDocument();
    expect(within(card).queryByText('Annual leave')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Month:/ })).toHaveTextContent('December');
  });
});

describe('departments, access and offboarding (people.js)', () => {
  const walt = member({ id: 'u-walt', fullName: 'Walt Worker', departmentId: 'd-ops' });

  it('shows other departments, and former members only with their filter', async () => {
    mockApi({
      '/people': [
        member({
          id: 'u-ana',
          fullName: 'Ana Person',
          otherDepartments: [{ id: 'd-ops', name: 'Operations' }],
        }),
        member({
          id: 'u-old',
          fullName: 'Olga Old',
          former: true,
          canEdit: false,
          lastWorkingDay: '2026-11-03',
        }),
      ],
    });
    renderWithApp(<TeamMembersPage />, { user: hr, path: '/workforce' });
    const user = userEvent.setup();
    expect(await screen.findByText('Also Operations')).toBeInTheDocument();
    expect(screen.queryByText('Olga Old')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /^Department:/ }));
    await user.click(screen.getByRole('option', { name: 'Operations' }));
    expect(screen.getByText('Ana Person')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /^Department:/ }));
    await user.click(screen.getByRole('option', { name: 'All departments' }));
    await user.click(screen.getByRole('button', { name: /^Employment type:/ }));
    await user.click(screen.getByRole('option', { name: 'Former members' }));
    expect(screen.getByText('Olga Old')).toBeInTheDocument();
    expect(screen.getByText('Left Nov 3, 2026')).toBeInTheDocument();
    expect(screen.getByText('Showing 1 of 1 former members')).toBeInTheDocument();
  });

  it('adds a department and sets who else works there', async () => {
    const calls = mockApi({
      '/people': [walt, member({ id: 'u-ana', fullName: 'Ana Person' })],
      '/departments': [department({ lead })],
      'POST /departments': department({ id: 'd-new', name: 'Success' }),
      'PUT /departments/d-design/members': { changed: 1 },
    });
    const { unmount } = renderWithApp(
      <DepartmentDialog d="dept" params={new URLSearchParams()} onClose={vi.fn()} />,
      { user: admin },
    );
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Add department' }));
    expect(await screen.findByText('This field is required.')).toBeInTheDocument();
    await user.type(screen.getByLabelText('Department name'), ' Success ');
    await user.click(screen.getByRole('button', { name: /^Lead:/ }));
    await user.click(await screen.findByRole('option', { name: 'Walt Worker' }));
    await user.click(screen.getByRole('button', { name: 'Add department' }));
    await waitFor(() => {
      expect(calls.find((c) => c.method === 'POST')?.body).toEqual({
        name: 'Success',
        leadUserId: 'u-walt',
      });
    });
    unmount();

    renderWithApp(
      <DepartmentMembersDialog
        d="dmem"
        params={new URLSearchParams('id=d-design')}
        onClose={vi.fn()}
      />,
      { user: hr },
    );
    expect(await screen.findByRole('checkbox', { name: 'Ana Person' })).toBeDisabled();
    await user.click(screen.getByRole('checkbox', { name: 'Walt Worker' }));
    await user.click(screen.getByRole('button', { name: 'Save members' }));
    await waitFor(() => {
      expect(calls.find((c) => c.method === 'PUT')?.body).toEqual({ userIds: ['u-walt'] });
    });
  });

  it('sets access and the Employee ID on the edit form, and offers offboarding', async () => {
    const calls = mockApi({
      '/departments': [department({ lead })],
      '/leave/rules': rulesView,
      '/people/u-1': detail({ accessChoices: ['EMPLOYEE', 'HR'], legalName: 'Anamika Person' }),
      'PATCH /people/u-1': detail(),
    });
    renderWithApp(form, { user: admin, path: '/workforce/u-1/edit' });
    const user = userEvent.setup();
    expect(await screen.findByLabelText('Full name')).toHaveValue('Anamika Person');
    expect(screen.getByRole('link', { name: 'Offboard team member' })).toHaveAttribute(
      'href',
      '/workforce/u-1/edit?d=offboard&id=u-1',
    );
    await user.clear(screen.getByLabelText('Employee ID'));
    await user.type(screen.getByLabelText('Employee ID'), '18');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(
      await screen.findByText('Use letters, a dash and a number, like BLT-0018.'),
    ).toBeInTheDocument();
    await user.clear(screen.getByLabelText('Employee ID'));
    await user.type(screen.getByLabelText('Employee ID'), 'blt-0018');
    await user.click(screen.getByRole('button', { name: /^System access:/ }));
    await user.click(await screen.findByRole('option', { name: 'HR' }));
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => {
      expect(calls.find((c) => c.method === 'PATCH')?.body).toMatchObject({
        employeeCode: 'BLT-0018',
        role: 'HR',
      });
    });
  });

  it('offboards with a last working day', async () => {
    const calls = mockApi({ '/people/u-1': detail(), 'POST /people/u-1/offboard': detail() });
    renderWithApp(
      <OffboardDialog d="offboard" params={new URLSearchParams('id=u-1')} onClose={vi.fn()} />,
      { user: hr },
    );
    await userEvent.click(await screen.findByRole('button', { name: 'Offboard' }));
    await waitFor(() => {
      expect(calls.find((c) => c.method === 'POST')?.body).toEqual({
        lastWorkingDay: '2026-12-02',
        note: null,
      });
    });
  });
});
