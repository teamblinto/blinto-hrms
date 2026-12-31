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
    typeName: 'Annual',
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

const ONBOARDING: NotificationInput['onboarding'] = {
  toCheck: [],
  mine: {
    status: 'DONE',
    sentOn: null,
    askedNote: null,
    askedOn: null,
    approvedByName: null,
    approvedOn: null,
    remindedOn: null,
    n: 0,
  },
  completed: [],
  open: null,
  followUps: [],
  overdue: [],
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
    myRequests: [],
    myCorrections: [],
    ruleChanges: [],
    officeTimeChange: null,
    leadChange: null,
    employmentChange: null,
    events: [],
    leave: { adjustments: [], categories: [], scheduled: [], usable: [], daysLeft: 'Annual 10' },
    late: { limit: 2, mine: [], warnedThisMonth: false, myWarnings: [], team: [], toDecide: [] },
    onboarding: ONBOARDING,
    announcements: [],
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
            typeName: 'Leave without pay',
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

  it('puts trial decisions after my correction results', () => {
    const due = person('ana', 'Ana Rahman', 'EMPLOYEE', {
      employmentType: 'PROBATION',
      trialEndsOn: '2026-12-10',
    });
    expect(
      keys({
        trials: [due],
        myCorrections: [{ id: 'x', date: '2026-12-01', status: 'APPROVED', appliedOn: TODAY }],
        activeIds: new Set(['me', 'ana', 'ben']),
      }),
    ).toEqual(['cr:x', 'e:ana:2026-12-10']);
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
          request('c', mine, { status: 'APPROVED', finalNote: 'Enjoy.' }),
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
    expect(items.at(-1)?.text).toBe('Annual leave, Dec 10 to Dec 11, 2026. Enjoy.');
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
    const line = (
      rule: string,
      employmentType: string | null = null,
      isNote = false,
      over: object = {},
    ) => ({
      id: rule,
      rule,
      before: '10',
      after: '12',
      changedByName: 'X',
      date: TODAY,
      isNote,
      employmentType,
      category: null,
      ...over,
    });
    const ruleChanges = [
      { version: 3, on: '2026-11-20', lines: [line('Casual leave')] },
      {
        version: 4,
        on: TODAY,
        lines: [
          line('Paid leave days', 'INTERN'),
          line('Paternity leave: days', null, false, { category: 'PATERNITY' }),
          line('Annual leave', 'FULL_TIME'),
          line('n', null, true),
          line('Sick'),
        ],
      },
    ] as NotificationInput['ruleChanges'];

    expect(buildNotifications(input({ ruleChanges }))).toEqual([
      expect.objectContaining({
        key: 'rules:4',
        text: 'Annual leave, 10 to 12. Good to know notes changed. Days left now: Annual 10.',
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

  it('lists upcoming events', () => {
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
            startTime: null,
            endTime: null,
            place: null,
            audience: 'ALL',
            departmentId: null,
          },
        ],
      }),
    );

    expect(items.map((n) => [n.key, n.title, n.text, n.when])).toEqual([
      ['ev:ev1', 'Town hall', 'Thu, Dec 3, All day', 'Upcoming'],
    ]);
  });

  it('tells me about late days past the allowance, HR about people to warn', () => {
    const items = buildNotifications(
      input({
        late: {
          limit: 2,
          mine: [1, 2, 3, 4, 5].map((n) => ({ date: `2026-12-0${String(n)}`, n })),
          warnedThisMonth: false,
          myWarnings: [],
          team: [
            { person: ana, count: 5, last: '2026-12-01', due: true, canWarn: true },
            { person: ben, count: 4, last: '2026-12-01', due: false, canWarn: true },
          ],
          toDecide: [],
        },
      }),
    );
    expect(items.map((n) => [n.title, n.kind, n.cta])).toEqual([
      ['Late arrival reminder', 'info', null],
      ['Coaching notice', 'info', null],
      ['Formal warning due', 'info', null],
      ['Formal warning to issue', 'action', 'Review'],
      ['Coaching notice', 'info', null],
    ]);
    expect(items[0]?.text).toBe('3 late arrivals this month. Latest on Thu, Dec 3.');
    expect(items[3]).toMatchObject({
      text: 'Md Ana Rahman, 5 late arrivals this month.',
      href: '/team-attendance/late/ana',
    });
  });

  it('shows a warning to the employee at each step, and the answer to HR', () => {
    const event = (kind: string, text: string) => ({ kind, byName: 'X', on: '2026-12-01', text });
    const warning = (status: string, events: object[], over = {}) =>
      ({
        id: 'w1',
        person: ana,
        month: '2026-11',
        lateDays: 5,
        status,
        acknowledged: false,
        events,
        days: [],
        canDecide: true,
        ...over,
      }) as never;
    const late = { ...input().late };
    const issued = event('ISSUED', 'Please be on time.');
    const answered = event('RESPONDED', 'Road work.');
    const mine = (w: never) => buildNotifications(input({ late: { ...late, myWarnings: [w] } }));
    expect(mine(warning('ISSUED', [issued]))).toEqual([
      expect.objectContaining({
        kind: 'action',
        title: 'Attendance warning issued',
        text: 'Please be on time.',
        href: '/attendance?d=warnreply&id=w1',
        cta: 'Respond',
      }),
    ]);
    expect(mine(warning('EXPLAINED', [issued, answered]))[0]).toMatchObject({ kind: 'info' });
    const confirmed = [issued, answered, event('CONFIRMED', '')];
    expect(mine(warning('CONFIRMED', confirmed))[0]).toMatchObject({
      kind: 'action',
      title: 'Attendance warning confirmed',
      text: '5 days late in November 2026.',
    });
    expect(mine(warning('CONFIRMED', confirmed, { acknowledged: true }))[0]?.kind).toBe('info');
    const [decide] = buildNotifications(
      input({ late: { ...late, toDecide: [warning('EXPLAINED', [issued, answered])] } }),
    );
    expect(decide).toMatchObject({
      key: 'wx:w1',
      text: 'Md Ana Rahman responded: Road work.',
      cta: 'Decide',
    });
  });

  it('onboarding: information to check, my own state, items, follow-ups and overdue tasks', () => {
    const items = buildNotifications(
      input({
        onboarding: {
          toCheck: [{ id: 'ana', name: 'Ana', n: 2, on: TODAY, hasBoard: true }],
          mine: {
            ...ONBOARDING.mine,
            status: 'AGAIN',
            askedNote: 'Add the area.',
            askedOn: TODAY,
            n: 3,
          },
          completed: [{ id: 'ben', name: 'Ben', on: TODAY }],
          open: { count: 3, first: 'Attendance Policy', on: TODAY, key: '3:x' },
          followUps: [{ id: 't1', n: 1, title: 'Handbook', dueOn: TODAY, on: TODAY }],
          overdue: [{ id: 't2', title: 'NID', dueOn: '2026-12-01' }],
        },
      }),
    );
    expect(items.map((n) => [n.key, n.title, n.text, n.href])).toEqual([
      [
        'in:ana:2',
        'Employee information to check',
        'Ana sent their information.',
        '/onboarding/ana',
      ],
      ['ia:3', 'HR needs your information again', 'Add the area.', '/profile?at=info'],
      ['od:ben', 'Onboarding completed', 'Ben finished every task.', '/onboarding/ben'],
      ['gv:3:x', 'HR gave you onboarding items', 'Attendance Policy and 2 more.', '/onboarding'],
      ['of:t1:1', 'Onboarding follow-up', 'Handbook. Due Dec 2, 2026.', '/onboarding'],
      ['oo:t2', 'Onboarding task overdue', 'NID. Due Dec 1, 2026.', '/onboarding'],
    ]);
    const missing = { ...ONBOARDING, mine: { ...ONBOARDING.mine, status: 'MISSING' as const } };
    expect(keys({ onboarding: missing })).toEqual(['im:']);
    expect(keys({ onboarding: missing, me: { ...input().me, role: 'OWNER' } })).toEqual([]);
    expect(keys({ onboarding: missing, me: { ...input().me, isSystemAccount: true } })).toEqual([]);
  });

  it('explains balance, category and planned rule changes, and shows announcements', () => {
    const items = buildNotifications(
      input({
        leave: {
          adjustments: [
            {
              id: 'a1',
              name: 'Annual',
              before: 14,
              after: 16,
              startsOn: TODAY,
              on: TODAY,
              later: false,
              planned: false,
              left: 12,
              reason: 'Worked two Saturdays.',
            },
            {
              id: 'a2',
              name: 'Annual',
              before: 16,
              after: 14,
              startsOn: '2027-01-01',
              on: TODAY,
              later: true,
              planned: true,
              left: 12,
              reason: 'Back to normal.',
            },
          ],
          categories: [
            {
              id: 'c1',
              name: 'Paternity',
              added: true,
              summary: '7 days each time',
              byName: 'Hana Hr',
              on: TODAY,
            },
          ],
          scheduled: [
            {
              id: 's1',
              text: 'Annual leave at one time: 7 to 9',
              startsOn: '2027-01-01',
              on: TODAY,
            },
          ],
          usable: [],
          daysLeft: '',
        },
        announcements: [
          { id: 'p1', title: 'Office closed', text: 'On Friday.', on: TODAY, canDelete: true },
        ],
      }),
    );
    expect(items.map((n) => [n.title, n.text])).toEqual([
      [
        'Annual leave balance increased',
        'Allocated days: 14 to 16. You have 12 days left. Reason: Worked two Saturdays.',
      ],
      [
        'Annual leave balance will change',
        'Allocated days: 16 to 14 from Jan 1, 2027. Reason: Back to normal.',
      ],
      ['You can now use paternity leave', '7 days each time. Added by Hana Hr.'],
      ['Leave rules change on Jan 1, 2027', 'Annual leave at one time: 7 to 9.'],
      ['Office closed', 'On Friday.'],
    ]);
    expect(items.at(-1)).toMatchObject({ icon: 'horn', href: '', canDelete: true });
  });
});
