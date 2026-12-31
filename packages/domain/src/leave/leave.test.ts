import { describe, expect, it } from 'vitest';

import {
  adjustmentPair,
  balance,
  canHave,
  carryOf,
  categorySummary,
  categoryWho,
  checks,
  daysInside,
  diffRules,
  goodToKnow,
  hasChanges,
  leaveDays,
  type LeaveOpening,
  type LeavePerson,
  leavePreview,
  type LeaveReq,
  leaveScore,
  type LeaveWorld,
  needsCert,
  notCounted,
  policyBreaks,
  reqDays,
  ruleChangeLines,
  ruleLines,
  rulesConfirmText,
  servedMonths,
  splitOf,
  splitText,
  statusText,
  teamAvailability,
  trialPeriodAt,
  typesFor,
  unpaidDays,
  validateRules,
} from '.';
import { FIXTURE } from './prototype.fixture';

const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;

function world(over: Partial<LeaveWorld> = {}): LeaveWorld {
  return {
    today: FIXTURE.today,
    rules: clone(FIXTURE.rules),
    holidays: new Map(Object.entries(FIXTURE.holidays)),
    people: new Map((clone(FIXTURE.people) as LeavePerson[]).map((p) => [p.id, p])),
    requests: clone(FIXTURE.requests) as LeaveReq[],
    openings: [],
    categories: clone(FIXTURE.categories) as LeaveWorld['categories'],
    adjustments: clone(FIXTURE.adjustments) as LeaveWorld['adjustments'],
    ...over,
  };
}

const W = world();
const req = (id: string): LeaveReq => {
  const r = W.requests.find((x) => x.id === id);
  if (!r) throw new Error(id);
  return r;
};
const asCalls = (l: readonly (readonly string[])[]): { kind: string; text: string }[] =>
  l.map(([kind, text]) => ({ kind: kind ?? '', text: text ?? '' }));

describe('prototype parity (data.js fixture, oracle outputs)', () => {
  it.each(Object.keys(FIXTURE.expect.checks))('checks(%s)', (id) => {
    const expected = FIXTURE.expect.checks[id as keyof typeof FIXTURE.expect.checks];
    expect(checks(W, req(id))).toEqual(asCalls(expected));
  });

  it.each(Object.keys(FIXTURE.expect.breaks))('policyBreaks(%s)', (id) => {
    expect(policyBreaks(W, req(id))).toEqual(
      FIXTURE.expect.breaks[id as keyof typeof FIXTURE.expect.breaks],
    );
  });

  it.each(Object.keys(FIXTURE.expect.balances))('balance(%s)', (id) => {
    const rows = balance(W, id, 2026).rows;
    const expected = FIXTURE.expect.balances[id as keyof typeof FIXTURE.expect.balances];
    expect(
      Object.fromEntries(
        rows.map((r) => [
          r.type,
          {
            total: r.total,
            used: r.used,
            booked: r.booked,
            pending: r.pending,
            left: r.left,
            over: r.over,
          },
        ]),
      ),
    ).toEqual(expected);
  });

  it.each(Object.keys(FIXTURE.expect.splits))('split, days and unpaid days (%s)', (id) => {
    const k = id as keyof typeof FIXTURE.expect.splits;
    expect(splitText(W, req(id))).toBe(FIXTURE.expect.splits[k]);
    expect(leaveDays(W, req(id))).toBe(FIXTURE.expect.days[k]);
    expect(unpaidDays(W, req(id))).toBe(FIXTURE.expect.unpaid[k]);
  });

  it.each(Object.keys(FIXTURE.expect.types))('typesFor(%s)', (id) => {
    expect(typesFor(W, W.people.get(id)!).map((x) => x.type)).toEqual(
      FIXTURE.expect.types[id as keyof typeof FIXTURE.expect.types],
    );
  });

  it.each(Object.keys(FIXTURE.expect.scores))('leaveScore(%s)', (id) => {
    expect(leaveScore(W, id, 2026)).toEqual(
      FIXTURE.expect.scores[id as keyof typeof FIXTURE.expect.scores],
    );
  });

  it.each(FIXTURE.expect.drafts.map((d, i) => [i, d] as const))('draft %i', (_, d) => {
    const draft = d.draft as unknown as LeaveReq;
    const p = leavePreview(W, { ...draft, hasAttachment: draft.hasCertificate });
    const word = (n: number, one: string, many: string): string =>
      n === 1 || n === 0.5 ? one : many;
    const s = p.strip!;
    const ours = [
      [s.daysSelected === 1 ? 'Day selected' : 'Days selected', s.daysSelected],
      ...(s.weekendDays === null
        ? []
        : [[s.weekendDays === 1 ? 'Weekend day' : 'Weekend days', s.weekendDays]]),
      ...(s.publicHolidays === null
        ? []
        : [[s.publicHolidays === 1 ? 'Public holiday' : 'Public holidays', s.publicHolidays]]),
      [word(s.leaveDays, 'Leave day', 'Leave days'), s.leaveDays],
      ...(s.daysWithoutPay
        ? [[word(s.daysWithoutPay, 'Day without pay', 'Days without pay'), s.daysWithoutPay]]
        : []),
      ...(s.leftAfter === null ? [] : [[s.leftAfterLabel, s.leftAfter]]),
    ];

    expect(ours).toEqual(d.cells);
    expect(p.holidaysNote).toBe(d.notes[0] ?? '');
    expect(p.calls).toEqual(asCalls(d.calls));
    expect(checks(W, draft)).toEqual(asCalls(d.checks));
    expect(splitOf(W, draft)).toEqual(d.split);
    expect(splitText(W, draft)).toBe(d.splitText);
    expect(unpaidDays(W, draft)).toBe(d.unpaid);
    expect(needsCert(draft, W, W.rules)).toBe(d.needsCert);
    expect(leaveDays(W, draft)).toBe(d.days);
    expect(notCounted(W, draft)).toBe(d.notCounted);
    expect(p.summary?.notCounted).toBe(d.notCounted);
  });
});

describe('team availability', () => {
  it.each(Object.keys(FIXTURE.expect.availability))('matches the prototype (%s)', (id) => {
    const e = FIXTURE.expect.availability[id as keyof typeof FIXTURE.expect.availability];
    const a = teamAvailability(W, req(id));
    const chip = { ON_LEAVE: 'On leave', PENDING: 'Leave pending', AVAILABLE: 'Available' };

    expect(a.title).toBe(e.title);
    expect(a.summary).toEqual(asCalls([e.summary])[0]);
    expect(a.rows.map((r) => [W.people.get(r.personId)?.name, r.detail, chip[r.state]])).toEqual(
      e.rows,
    );
  });
});

describe('day counting', () => {
  const hol = new Map([['2026-12-16', 'Victory Day']]);

  it('counts working days, half days and off-day halves', () => {
    expect(reqDays({ from: '2026-12-14', to: '2026-12-20' }, hol)).toBe(4);
    expect(reqDays({ from: '2026-12-15', to: '2026-12-15', half: 'AM' }, hol)).toBe(0.5);
    expect(reqDays({ from: '2026-12-16', to: '2026-12-16', half: 'PM' }, hol)).toBe(0);
    expect(reqDays({ from: '2026-12-19', to: '2026-12-20' }, hol)).toBe(0);
  });

  const w = { categories: FIXTURE.categories as LeaveWorld['categories'], holidays: hol };
  const annual = (from: string, to: string, half: 'AM' | null = null) => ({
    type: 'ANNUAL',
    from,
    to,
    half,
  });

  it('explains weekends and holidays', () => {
    expect(notCounted(w, annual('2026-12-14', '2026-12-20'))).toBe(
      'Victory Day (Dec 16) is a public holiday and is not counted. 2 weekend days are not counted.',
    );
    expect(notCounted(w, annual('2026-12-19', '2026-12-19'))).toBe('1 weekend day is not counted.');
    expect(notCounted(w, annual('2026-12-14', '2026-12-15'))).toBe('');
  });

  it('counts the part of a request inside a month', () => {
    const dec = ['2026-12-01', '2026-12-31'] as const;
    expect(daysInside(w, annual('2026-11-27', '2026-12-02'), ...dec)).toBe(2);
    expect(daysInside(w, annual('2026-11-30', '2026-11-30', 'AM'), ...dec)).toBe(0);
    expect(daysInside(w, annual('2026-12-01', '2026-12-01', 'AM'), ...dec)).toBe(0.5);
    expect(daysInside(w, { type: 'MATERNITY', from: '2026-12-10', to: '2027-02-01' }, ...dec)).toBe(
      22,
    );
  });
});

describe('balances (D4, D5)', () => {
  const opening = (o: Partial<LeaveOpening>): LeaveOpening => ({
    userId: 'p01',
    year: 2026,
    type: 'ANNUAL',
    entitledDays: null,
    openingUsedDays: 0,
    carriedDays: 0,
    ...o,
  });

  it('uses the 2026 opening figures and carried days', () => {
    const w = world({
      adjustments: [],
      openings: [
        opening({ entitledDays: 18, openingUsedDays: 3 }),
        opening({ year: 2027, carriedDays: 6 }),
      ],
    });
    const annual2026 = balance(w, 'p01', 2026).rows[0];
    expect(annual2026).toMatchObject({ type: 'ANNUAL', total: 18, used: 8, pending: 4, left: 10 });
    expect(balance(w, 'p01', 2027).rows[0]).toMatchObject({ total: 20, used: 0, left: 20 });
  });

  it('rounds day sums to 2 decimals (L6)', () => {
    // 18.1 + 0.1 is 18.200000000000003 in floats.
    const w = world({
      openings: [opening({ entitledDays: 18.1, carriedDays: 0.1, openingUsedDays: 3.2 })],
    });
    expect(balance(w, 'p01', 2026).rows[0]).toMatchObject({ total: 18.2, used: 8.2, left: 10 });
    expect(carryOf(w, 'p01', 2026)).toBe(10);
  });

  it('floors left at zero and reports days over', () => {
    const w = world({ openings: [opening({ entitledDays: 4, openingUsedDays: 5 })] });
    expect(balance(w, 'p01', 2026).rows[0]).toMatchObject({ total: 4, used: 5, left: 0, over: 1 });
  });

  it('days a balance does not cover become leave without pay, not days over', () => {
    const w = world({ openings: [opening({ entitledDays: 4 })] });
    expect(balance(w, 'p01', 2026).rows[0]).toMatchObject({ total: 4, used: 4, left: 0, over: 0 });
  });

  it('trial staff have one casual row counted from the start of the trial', () => {
    const b = balance(W, 'p16', 2026);
    expect(b.kind).toBe('TRIAL');
    expect(b.rows).toEqual([
      {
        type: 'CASUAL',
        name: 'Casual',
        carried: 0,
        total: 3,
        used: 2,
        booked: 0,
        pending: 0,
        left: 1,
        over: 0,
      },
    ]);
    const later = world();
    later.people.get('p16')!.employmentTypeSince = '2026-11-01';
    expect(balance(later, 'p16', 2026).rows[0]).toMatchObject({ used: 1, left: 2 });
  });

  it('carryOf: unused annual, every approved request counted, never negative, capped at 60', () => {
    expect(carryOf(W, 'p01', 2026)).toBe(9); // 14 − 5 approved; the pending request does not count
    expect(
      carryOf(world({ openings: [opening({ entitledDays: 2, openingUsedDays: 1 })] }), 'p01', 2026),
    ).toBe(0);
    expect(carryOf(world({ openings: [opening({ entitledDays: 80 })] }), 'p01', 2026)).toBe(60);
    const future = world();
    (future.requests as LeaveReq[]).push({
      ...req('h5'),
      id: 'f1',
      from: '2026-12-28',
      to: '2026-12-29',
      seq: '9999',
    });
    expect(carryOf(future, 'p01', 2026)).toBe(7);
  });
});

describe("a person's own days (entitle.js)", () => {
  const change = (o: Partial<LeaveWorld['adjustments'][number]>) => ({
    id: 'a1',
    userId: 'p02',
    type: 'ANNUAL',
    before: 14,
    after: 16,
    startsOn: '2026-11-01',
    employmentType: 'FULL_TIME' as const,
    removed: false,
    ...o,
  });
  const annual = (adjustments: LeaveWorld['adjustments'], year = 2026) =>
    balance(world({ adjustments }), 'p02', year).rows.find((r) => r.type === 'ANNUAL')?.total;

  it('adds the difference, so a later policy change still reaches the person', () => {
    expect(annual([change({})])).toBe(16);
    const w = world({ adjustments: [change({})] });
    w.categories.find((c) => c.code === 'ANNUAL')!.days = 20;
    expect(balance(w, 'p02', 2026).rows[0]?.total).toBe(22);
  });

  it('ignores removed and planned changes, and ones made for another employment type', () => {
    expect(annual([change({ removed: true })])).toBe(14);
    expect(annual([change({ startsOn: '2027-01-01' })])).toBe(14);
    expect(annual([change({ startsOn: '2027-01-01' })], 2027)).toBe(16);
    expect(annual([change({ employmentType: 'PROBATION' })])).toBe(14);
  });

  it('shows a planned change against the days on the day it starts', () => {
    const planned = change({ id: 'a2', before: 14, after: 16, startsOn: '2027-01-01' });
    const w = world({ adjustments: [change({ after: 15 }), planned] });
    expect(adjustmentPair(w, planned)).toEqual([15, 17]);
    expect(adjustmentPair(w, { ...planned, removed: true })).toEqual([14, 16]);
  });
});

describe('leave categories (entitle.js)', () => {
  it('counts full months of service', () => {
    expect(servedMonths('2026-05-24', '2026-11-24')).toBe(6);
    expect(servedMonths('2026-05-25', '2026-11-24')).toBe(5);
    expect(servedMonths('2024-11-24', '2026-11-24')).toBe(24);
  });

  it('checks service, employment type, who HR added, and whether it is on', () => {
    const w = world();
    const p = w.people.get('p02')!;
    const study = {
      ...w.categories[0]!,
      code: 'STUDY',
      name: 'Study',
      core: false,
      monthsOfService: 12,
    };
    expect(canHave(w, { ...p, joinedOn: '2025-11-24' }, study)).toBe(true);
    expect(canHave(w, { ...p, joinedOn: '2025-11-25' }, study)).toBe(false);
    expect(canHave(w, p, { ...study, active: false })).toBe(false);
    expect(canHave(w, p, { ...study, assignedOnly: true })).toBe(false);
    expect(canHave(w, { ...p, categories: ['STUDY'] }, { ...study, assignedOnly: true })).toBe(
      true,
    );
    expect(canHave(w, { ...p, employmentType: 'INTERN' }, study)).toBe(false);
  });

  it('describes a category', () => {
    const [annual, , , maternity] = world().categories;
    expect(categorySummary(annual!)).toBe('14 days every year');
    expect(categorySummary(maternity!)).toBe('120 days each time, every calendar day counts');
    expect(categoryWho(maternity!, 2)).toBe('Only people HR adds (2)');
    expect(categoryWho({ ...annual!, monthsOfService: 1 }, 0)).toBe('Full time, after 1 month');
  });

  it('a yearly category HR adds only uses its own balance', () => {
    const w = world();
    (w.categories as LeaveWorld['categories'][number][]).push({
      ...w.categories[0]!,
      code: 'STUDY',
      name: 'Study',
      days: 2,
      core: false,
    });
    const r: LeaveReq = {
      ...req('h3'),
      id: null,
      userId: 'p02',
      type: 'STUDY',
      status: 'DRAFT',
      from: '2026-12-07',
      to: '2026-12-09',
    };
    expect(splitOf(w, r)).toEqual({ STUDY: 2, UNPAID: 1 });
    expect(splitText(w, r)).toBe('Paid from 2 study, 1 without pay');
  });
});

describe('days another leave took', () => {
  it('lower the annual days carried to the next year', () => {
    const w = world({
      openings: [
        {
          userId: 'p02',
          year: 2026,
          type: 'SICK',
          entitledDays: 0,
          openingUsedDays: 0,
          carriedDays: 0,
        },
        {
          userId: 'p02',
          year: 2026,
          type: 'CASUAL',
          entitledDays: 0,
          openingUsedDays: 0,
          carriedDays: 0,
        },
      ],
    });
    const before = carryOf(w, 'p02', 2026);
    const sick: LeaveReq = {
      ...req('h3'),
      id: 'x9',
      userId: 'p02',
      type: 'SICK',
      status: 'APPROVED',
      from: '2026-11-17',
      to: '2026-11-18',
      half: null,
      seq: '9999',
    };
    const after = { ...w, requests: [...w.requests, sick] };
    expect(splitText(after, sick)).toBe('Paid from 2 annual');
    expect(carryOf(after, 'p02', 2026)).toBe(before - 2);
  });

  it('leaves the years before the rule started as people saw them', () => {
    const sick: LeaveReq = {
      ...req('h3'),
      id: 'over',
      userId: 'p02',
      type: 'SICK',
      from: '2026-11-02',
      to: '2026-11-30',
      half: null,
      status: 'APPROVED',
    };
    const w = {
      requests: [...W.requests.filter((r) => r.userId !== 'p02'), sick],
      openings: [
        {
          userId: 'p02',
          year: 2026,
          type: 'CASUAL',
          entitledDays: 0,
          openingUsedDays: 0,
          carriedDays: 0,
        },
      ],
    };
    const row = (x: LeaveWorld, type: string) =>
      balance(x, 'p02', 2026).rows.find((b) => b.type === type)!;
    const old = world({ ...w, coverFromYear: 2027 });
    expect(row(old, 'SICK').over).toBeGreaterThan(0);
    expect(row(old, 'ANNUAL').used).toBe(0);
    expect(splitText(old, sick)).toBe('');
    expect(carryOf(old, 'p02', 2026)).toBeGreaterThan(carryOf(world(w), 'p02', 2026));
    // From its first year on, the next balance pays.
    expect(row(world({ ...w, coverFromYear: 2026 }), 'SICK').over).toBe(0);
    expect(row(world({ ...w, coverFromYear: 2026 }), 'ANNUAL').used).toBeGreaterThan(0);
  });
});

describe('policy breaks', () => {
  it('uses the rules snapshot of a decided request', () => {
    const w = world();
    const r = { ...req('r4'), rules: { ...w.rules, notice: { ...w.rules.notice, CASUAL: 1 } } };
    expect(policyBreaks(w, r)).toEqual([]);
  });

  it('judges a past trial period from the employment history', () => {
    const w = world();
    const p = w.people.get('p16')!;
    p.employmentType = 'FULL_TIME';
    p.employmentTypeSince = '2026-11-20';
    p.trialEndsOn = null;
    p.pastTrials = [{ type: 'PROBATION', since: '2026-10-05', endsOn: '2026-11-19' }];
    expect(trialPeriodAt(p, '2026-11-12')?.type).toBe('PROBATION');
    const r: LeaveReq = {
      ...req('t2'),
      id: 'x1',
      from: '2026-11-13',
      to: '2026-11-16',
      appliedOn: '2026-11-12',
      seq: '9999',
    };
    (w.requests as LeaveReq[]).push(r);
    expect(policyBreaks(w, r)).toEqual(['1 day over the 3 paid days for the probation period.']);
  });

  it('flags a missing medical certificate, but not going over a balance', () => {
    const w = world();
    const r: LeaveReq = {
      ...req('h3'),
      id: 'x2',
      from: '2026-11-25',
      to: '2026-11-27',
      appliedOn: '2026-11-25',
      seq: '9999',
      hasCertificate: false,
    };
    (w.requests as LeaveReq[]).push(r);
    expect(policyBreaks(w, r)).toEqual([
      'No medical certificate. 3 or more sick days in a row need a medical certificate.',
    ]);
    expect(policyBreaks(w, { ...r, hasCertificate: true })).toEqual([]);
    expect(policyBreaks(w, { ...r, to: '2026-12-31', hasCertificate: true })).toEqual([]);
  });

  it('an excused break does not lower the score', () => {
    const w = world();
    const yasin = w.requests.find((x) => x.id === 'r4')!;
    yasin.excused = true;
    expect(leaveScore(w, 'p05', 2026)).toEqual({ score: 100, good: 1, broke: 0, total: 1 });
  });
});

describe('status text', () => {
  it('names the final decider by level', () => {
    expect(statusText('PENDING_FINAL', { role: 'EMPLOYEE' })).toBe('Pending HR approval');
    expect(statusText('PENDING_FINAL', { role: 'HR' })).toBe('Pending Admin approval');
    expect(statusText('PENDING_FINAL', { role: 'ADMIN' })).toBe('Pending Owner approval');
    expect(statusText('PENDING_MANAGER', { role: 'ADMIN' })).toBe('Pending manager');
  });
});

describe('leave rules', () => {
  const rules = clone(FIXTURE.rules);

  it('validates 0..365 in each field step', () => {
    expect(validateRules(rules)).toEqual({});
    expect(
      validateRules({
        ...rules,
        sickCert: 1.5,
        trial: { ...rules.trial, INTERN: 400 },
      }),
    ).toEqual({
      trINTERN: 'Enter 0 to 365, in half day steps.',
      sickCert: 'Enter a whole number from 0 to 365.',
    });
    expect(
      validateRules({ ...rules, maxCasualPerMonth: 2.5, trial: { PROBATION: 0.25, INTERN: 3 } }),
    ).toEqual({
      trPROBATION: 'Enter 0 to 365, in half day steps.',
    });
  });

  it('diffs fields and notes into the change log and confirm text', () => {
    const next = { ...clone(rules), sickCert: 4, maxCasualPerMonth: 2.5 };
    const d = diffRules(rules, ['Old note'], next, ['  New note ', '']);
    expect(hasChanges(d)).toBe(true);
    expect(rulesConfirmText(d)).toBe(
      'Sick leave: medical certificate needed from: 3 to 4. Casual leave in a month: 2 to 2.5. Good to know notes change. Leave balances update now. Leave that is already decided does not change.',
    );
    expect(rulesConfirmText(d, '2027-02-01')).toContain('Starts on Feb 1, 2027.');
    expect(ruleChangeLines(d)).toEqual([
      {
        rule: 'Sick leave: medical certificate needed from',
        before: '3',
        after: '4',
        employmentType: null,
        isNote: false,
      },
      {
        rule: 'Casual leave in a month',
        before: '2',
        after: '2.5',
        employmentType: 'FULL_TIME',
        isNote: false,
      },
      {
        rule: 'Good to know',
        before: 'Old note',
        after: 'New note',
        employmentType: null,
        isNote: true,
      },
    ]);
    const notesOnly = diffRules(rules, ['A'], rules, ['A', 'B']);
    expect(rulesConfirmText(notesOnly)).toBe(
      'The Good to know notes in the leave policy change for everyone.',
    );
    expect(ruleChangeLines(notesOnly)).toEqual([
      { rule: 'Good to know', before: 'None', after: 'B', employmentType: null, isNote: true },
    ]);
    expect(hasChanges(diffRules(rules, ['A'], clone(rules), [' A ']))).toBe(false);
  });

  it('writes the policy lines from the rules', () => {
    expect(ruleLines(rules, false, 'HR')).toEqual([
      '3 or more sick days in a row need a medical certificate.',
      'Weekends and public holidays are not counted.',
      'A request outside the other rules is not blocked. HR reviews it.',
    ]);
    expect(goodToKnow({ ...rules, sickCert: 1 }, ['Note.'], true, 'Admin')).toEqual([
      'Sick leave needs a medical certificate.',
      'Weekends and public holidays are not counted.',
      'A request outside the other rules is not blocked. Admin reviews it. Days over your paid leave are normally without pay.',
      'Note.',
    ]);
    expect(ruleLines({ sickCert: 0 }, false, 'HR')).toHaveLength(2);
  });
});
