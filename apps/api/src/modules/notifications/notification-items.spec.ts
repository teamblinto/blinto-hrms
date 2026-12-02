import type { LeaveRequestItem, OfficeTime, PersonRef, Role } from '@repo/types';

import { buildNotifications, type NotificationInput } from './notification-items';

const TODAY = '2026-12-02'; // a Wednesday

const person = (
  id: string,
  fullName: string,
  role: Role = 'EMPLOYEE',
  extra: Partial<PersonRef> = {},
): PersonRef => ({
  id,
  employeeCode: `BLT-${id}`,
  fullName,
  jobTitle: null,
  role,
  employmentType: 'FULL_TIME',
  trialEndsOn: null,
  departmentId: 'd1',
  departmentName: 'Design',
  avatarFileId: null,
  joinedOn: '2025-01-06',
  ...extra,
});

const ana = person('ana', 'Md Ana Rahman');
const ben = person('ben', 'Ben Karim');
const gone = person('gone', 'Former Person');

const request = (id: string, who: PersonRef, extra: Partial<LeaveRequestItem> = {}) =>
  ({
    id,
    person: who,
    type: 'ANNUAL',
    from: '2026-12-10',
    to: '2026-12-11',
    half: null,
    status: 'PENDING_MANAGER',
    appliedOn: '2026-12-01',
    autoApproved: false,
    ...extra,
  }) as LeaveRequestItem;

const officeTime: OfficeTime = {
  effectiveFrom: '2026-12-07',
  start: 540,
  end: 1080,
  breakStart: 780,
  breakEnd: 840,
  graceMinutes: 15,
  latestArrival: 600,
  monthlyLateLimit: 2,
};

function input(over: Partial<NotificationInput> = {}): NotificationInput {
  return {
    me: {
      id: 'me',
      role: 'HR',
      departmentId: 'd1',
      leadsDepartmentId: null,
      employmentType: 'FULL_TIME',
    },
    today: TODAY,
    activeIds: new Set(['me', 'ana', 'ben']),
    clockInBy: null,
    decidable: [],
    reviews: [],
    corrections: [],
    trials: [],
    autoSick: [],
    myRequests: [],
    myCorrections: [],
    ruleChanges: [],
    officeTimeChange: null,
    leadChange: null,
    employmentChange: null,
    events: [],
    clockEvents: [],
    ...over,
  };
}

const keys = (over: Partial<NotificationInput>) =>
  buildNotifications(input(over)).map((n) => n.key);

describe('buildNotifications (§7.14)', () => {
  it('is empty with nothing to say', () => {
    expect(buildNotifications(input())).toEqual([]);
  });

  it('reminds me to clock in only when the service says so', () => {
    const [item] = buildNotifications(input({ clockInBy: 510 }));

    expect(item).toMatchObject({
      key: `clock:${TODAY}`,
      kind: 'action',
      title: 'You have not clocked in',
      text: 'Clock in by 8:30 AM to be on time.',
      when: 'Today',
      href: '/dashboard',
      cta: 'Go to dashboard',
      read: false,
    });
  });

  it('splits decidable leave into manager (q:) and final (p:) items', () => {
    const items = buildNotifications(
      input({
        decidable: [
          request('r1', ana),
          request('r2', ben, {
            status: 'PENDING_FINAL',
            type: 'UNPAID',
            from: '2026-12-03',
            to: '2026-12-03',
            half: 'AM',
          }),
        ],
      }),
    );

    expect(items).toEqual([
      expect.objectContaining({
        key: 'q:r1',
        title: 'Team leave needs your approval',
        text: 'Md Ana Rahman, Annual leave, Dec 10 to Dec 11, 2026',
        when: 'Dec 1, 2026',
        href: '/team/r1',
        cta: 'Review',
      }),
      expect.objectContaining({
        key: 'p:r2',
        title: 'Leave approval needed',
        text: 'Ben Karim, Leave without pay, Dec 3, 2026, AM',
      }),
    ]);
  });

  it('never shows former members, system accounts or myself as subjects', () => {
    expect(
      keys({
        decidable: [request('r1', gone)],
        reviews: [request('r2', gone)],
        autoSick: [request('r3', gone, { autoApproved: true })],
        clockEvents: [
          { person: gone, inAt: 500, outAt: 900 },
          { person: person('me', 'My Self'), inAt: 500, outAt: null },
        ],
      }),
    ).toEqual([]);
  });

  it('renders review requests and corrections', () => {
    const items = buildNotifications(
      input({
        reviews: [request('r9', ana, { status: 'REJECTED' })],
        corrections: [
          {
            id: 'c1',
            person: ben,
            date: '2026-12-01',
            kind: 'TIME',
            requestedIn: 540,
            requestedOut: null,
            recordedIn: null,
            recordedOut: null,
            appliedOn: '2026-12-01',
          },
          {
            id: 'c2',
            person: ana,
            date: '2026-11-30',
            kind: 'EXCEPTION',
            requestedIn: null,
            requestedOut: null,
            recordedIn: 600,
            recordedOut: 1000,
            appliedOn: '2026-12-01',
          },
        ] as NotificationInput['corrections'],
      }),
    );

    expect(items.map((n) => [n.key, n.text])).toEqual([
      ['v:r9', 'Md Ana Rahman asked for a review of a rejected request.'],
      ['c:c1', 'Ben Karim, Tue, Dec 1, 9:00 AM to now'],
      ['c:c2', 'Md Ana Rahman, Mon, Nov 30, Exception'],
    ]);
  });

  it('asks HR-family for trial decisions within 14 days, only for people below them', () => {
    const trials = [
      person('ana', 'Ana Rahman', 'EMPLOYEE', {
        employmentType: 'PROBATION',
        trialEndsOn: '2026-12-16',
      }),
      person('ben', 'Ben Karim', 'EMPLOYEE', {
        employmentType: 'INTERN',
        trialEndsOn: '2026-11-30',
      }),
      person('cid', 'Cid Late', 'EMPLOYEE', {
        employmentType: 'INTERN',
        trialEndsOn: '2026-12-17',
      }),
      person('hr2', 'Other Hr', 'HR', { employmentType: 'PROBATION', trialEndsOn: '2026-12-03' }),
    ];
    const activeIds = new Set(['me', 'ana', 'ben', 'cid', 'hr2']);
    const items = buildNotifications(input({ trials, activeIds }));

    expect(items.map((n) => [n.key, n.title, n.text, n.href])).toEqual([
      [
        'e:ana:2026-12-16',
        'Probation decision needed',
        'Ana Rahman, ends Dec 16, 2026',
        '/workforce/ana/edit',
      ],
      [
        'e:ben:2026-11-30',
        'Internship decision needed',
        'Ben Karim, ended Nov 30, 2026',
        '/workforce/ben/edit',
      ],
    ]);
    expect(keys({ trials, activeIds, me: { ...input().me, role: 'EMPLOYEE' } })).toEqual([]);
  });

  it('shows auto-approved sick leave still running', () => {
    const items = buildNotifications(
      input({
        autoSick: [
          request('s1', ana, {
            type: 'SICK',
            from: '2026-12-02',
            to: '2026-12-02',
            autoApproved: true,
          }),
          request('s2', ben, {
            type: 'SICK',
            from: '2026-11-20',
            to: '2026-12-01',
            autoApproved: true,
          }),
        ],
      }),
    );

    expect(items).toEqual([
      expect.objectContaining({
        key: 's:s1',
        kind: 'info',
        title: 'Md Ana Rahman is on sick leave', // full name, topbar.js:5
        text: 'Dec 2, 2026. No approval needed.',
        cta: null,
      }),
    ]);
  });

  it('puts trial decisions after sick leave and my correction results (topbar.js:12-16)', () => {
    const due = person('ana', 'Ana Rahman', 'EMPLOYEE', {
      employmentType: 'PROBATION',
      trialEndsOn: '2026-12-10',
    });
    expect(
      keys({
        trials: [due],
        autoSick: [request('s1', ben, { type: 'SICK', to: TODAY, autoApproved: true })],
        myCorrections: [{ id: 'x', date: '2026-12-01', status: 'APPROVED', appliedOn: TODAY }],
        activeIds: new Set(['me', 'ana', 'ben']),
      }),
    ).toEqual(['s:s1', 'cr:x', 'e:ana:2026-12-10']);
  });

  it('tracks my own requests by status and skips drafts and withdrawals', () => {
    const me = { ...input().me, role: 'EMPLOYEE' as const };
    const mine = person('me', 'My Self');
    const items = buildNotifications(
      input({
        me,
        myRequests: [
          request('a', mine),
          request('b', mine, { status: 'PENDING_FINAL' }),
          request('c', mine, { status: 'APPROVED' }),
          request('d', mine, { status: 'WITHDRAWN' }),
          request('e', mine, { status: 'DRAFT' }),
        ],
      }),
    );

    expect(items.map((n) => [n.key, n.title, n.href])).toEqual([
      ['m:a:PENDING_MANAGER', 'Leave request sent to your line manager', '/leaves'],
      ['m:b:PENDING_FINAL', 'Leave request waiting for HR', '/leaves'],
      ['m:c:APPROVED', 'Leave request approved', '/leaves'],
    ]);
  });

  it('reports my decided corrections', () => {
    expect(
      buildNotifications(
        input({
          myCorrections: [
            { id: 'x', date: '2026-12-01', status: 'REJECTED', appliedOn: '2026-12-01' },
          ],
        }),
      )[0],
    ).toMatchObject({
      key: 'cr:x',
      title: 'Attendance correction rejected',
      text: 'Tue, Dec 1',
      href: '/attendance',
    });
  });

  it('shows the latest rules change that touches my employment type, never to the owner', () => {
    const line = (rule: string, isNote = false) => ({
      id: rule,
      rule,
      before: '10',
      after: '12',
      changedByName: 'X',
      date: TODAY,
      isNote,
    });
    const ruleChanges = [
      { version: 3, on: '2026-11-20', lines: [line('Casual leave')], employmentTypes: [null] },
      {
        version: 4,
        on: TODAY,
        lines: [line('Paid leave days'), line('Annual leave'), line('n', true), line('Sick')],
        employmentTypes: ['INTERN', 'FULL_TIME', null, null],
      },
    ] as NotificationInput['ruleChanges'];

    expect(buildNotifications(input({ ruleChanges }))).toEqual([
      expect.objectContaining({
        key: 'rules:4',
        text: 'Annual leave, 10 to 12. Good to know notes changed',
        when: 'Dec 2, 2026',
      }),
    ]);
    expect(keys({ ruleChanges, me: { ...input().me, role: 'OWNER' } })).toEqual([]);
  });

  it('describes office time, lead and employment changes', () => {
    const items = buildNotifications(
      input({
        officeTimeChange: {
          changeId: 't1',
          version: officeTime,
          startsOn: '2026-12-07',
          on: '2026-12-01',
        },
        leadChange: { changeId: 'l1', departmentName: 'Design', byName: null, on: '2026-12-01' },
        employmentChange: {
          changeId: 'm1',
          toType: 'FULL_TIME',
          byName: 'Admin Person',
          on: '2026-12-01',
        },
      }),
    );

    expect(items.map((n) => [n.key, n.title, n.text])).toEqual([
      [
        'time:t1',
        'Office time updated',
        'Shift 9:00 AM to 6:00 PM. Late after 9:15 AM. Starts Dec 7, 2026.',
      ],
      [
        'lead:l1',
        'You now lead Design',
        'Assigned by System. Team leave requests come to you first.',
      ],
      [
        'emp:m1',
        'You are now a full time employee',
        'Changed by Admin Person. Your leave balance is updated.',
      ],
    ]);
  });

  it('lists upcoming events and colleagues clocking in and out without times (D11)', () => {
    const items = buildNotifications(
      input({
        events: [
          {
            id: 'ev1',
            title: 'Town hall',
            type: 'COMPANY',
            startDate: '2026-12-03',
            endDate: '2026-12-04',
            timeText: 'All day',
            placeText: 'To be confirmed',
            audienceText: 'All departments',
            description: null,
            canEdit: true,
          },
        ],
        clockEvents: [
          { person: ana, inAt: 530, outAt: 1000 },
          { person: ben, inAt: 545, outAt: null },
          { person: person('cid', 'Cid Absent'), inAt: null, outAt: null },
        ],
        activeIds: new Set(['me', 'ana', 'ben', 'cid']),
      }),
    );

    expect(items.map((n) => [n.key, n.title, n.text, n.when])).toEqual([
      ['ev:ev1', 'Town hall', 'Thu, Dec 3, All day', 'Upcoming'],
      [`in:ana:${TODAY}`, 'Md Ana Rahman clocked in', '', 'Today'],
      [`in:ben:${TODAY}`, 'Ben Karim clocked in', '', 'Today'],
      [`out:ana:${TODAY}`, 'Md Ana Rahman clocked out', '', 'Today'],
    ]);
    expect(items.some((n) => /\d:\d\d/.test(n.text + n.title))).toBe(false);
  });
});
