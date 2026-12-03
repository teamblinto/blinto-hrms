import { describe, expect, it } from 'vitest';

import {
  balance,
  carryOf,
  checks,
  daysInside,
  diffRules,
  goodToKnow,
  hasChanges,
  type LeaveOpening,
  type LeavePerson,
  leavePreview,
  type LeaveReq,
  leaveScore,
  type LeaveWorld,
  noApproval,
  notCounted,
  policyBreaks,
  reqDays,
  ruleChangeLines,
  ruleLines,
  rulesConfirmText,
  statusText,
  teamAvailability,
  trialPeriodAt,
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
          r.type[0] + r.type.slice(1).toLowerCase(),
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

  it.each(Object.keys(FIXTURE.expect.scores))('leaveScore(%s)', (id) => {
    expect(leaveScore(W, id, 2026)).toEqual(
      FIXTURE.expect.scores[id as keyof typeof FIXTURE.expect.scores],
    );
  });

  it.each(FIXTURE.expect.drafts.map((d, i) => [i, d] as const))('draft %i', (_, d) => {
    const draft = d.draft as unknown as LeaveReq;
    const p = leavePreview(W, { ...draft, userId: draft.userId });
    const cells = d.check.cells.map(([, v, label]) => [label, v]);
    const ours = p.strip
      ? [
          [p.strip.daysSelected === 1 ? 'Day selected' : 'Days selected', p.strip.daysSelected],
          [p.strip.weekendDays === 1 ? 'Weekend day' : 'Weekend days', p.strip.weekendDays],
          [
            p.strip.publicHolidays === 1 ? 'Public holiday' : 'Public holidays',
            p.strip.publicHolidays,
          ],
          [
            p.strip.leaveDays === 1 || p.strip.leaveDays === 0.5 ? 'Leave day' : 'Leave days',
            p.strip.leaveDays,
          ],
          ...(p.strip.daysWithoutPay
            ? [
                [
                  p.strip.daysWithoutPay === 1 || p.strip.daysWithoutPay === 0.5
                    ? 'Day without pay'
                    : 'Days without pay',
                  p.strip.daysWithoutPay,
                ],
              ]
            : []),
          ...(p.strip.leftAfter === null ? [] : [[p.strip.leftAfterLabel, p.strip.leftAfter]]),
        ]
      : [];

    expect(ours).toEqual(cells);
    expect(p.holidaysNote).toBe(d.check.note);
    expect(p.calls).toEqual(asCalls(d.check.calls));
    expect(p.autoApproved).toBe(d.noApproval);
    expect(noApproval(W, draft)).toBe(d.noApproval);
    expect(checks(W, draft)).toEqual(asCalls(d.checks));
    expect(notCounted(draft, W.holidays)).toBe(d.notCounted);
    expect(p.summary?.notCounted).toBe(d.notCounted);
  });

  it.each(Object.keys(FIXTURE.expect.availability))('teamAvailability(%s)', (id) => {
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

  it('explains weekends and holidays', () => {
    expect(notCounted({ from: '2026-12-14', to: '2026-12-20' }, hol)).toBe(
      'Victory Day (Dec 16) is a public holiday and is not counted. 2 weekend days are not counted.',
    );
    expect(notCounted({ from: '2026-12-19', to: '2026-12-19' }, hol)).toBe(
      '1 weekend day is not counted.',
    );
    expect(notCounted({ from: '2026-12-14', to: '2026-12-15' }, hol)).toBe('');
  });

  it('counts the part of a request inside a month', () => {
    expect(
      daysInside({ from: '2026-11-27', to: '2026-12-02' }, '2026-12-01', '2026-12-31', hol),
    ).toBe(2);
    expect(
      daysInside(
        { from: '2026-11-30', to: '2026-11-30', half: 'AM' },
        '2026-12-01',
        '2026-12-31',
        hol,
      ),
    ).toBe(0);
    expect(
      daysInside(
        { from: '2026-12-01', to: '2026-12-01', half: 'AM' },
        '2026-12-01',
        '2026-12-31',
        hol,
      ),
    ).toBe(0.5);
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
    const w = world({ openings: [opening({ entitledDays: 4 })] });
    expect(balance(w, 'p01', 2026).rows[0]).toMatchObject({ total: 4, used: 5, left: 0, over: 1 });
  });

  it('trial staff have one casual row counted from the start of the trial', () => {
    const b = balance(W, 'p16', 2026);
    expect(b.kind).toBe('TRIAL');
    expect(b.rows).toEqual([
      { type: 'CASUAL', total: 3, used: 2, booked: 0, pending: 0, left: 1, over: 0 },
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

describe('auto-approval (noApproval)', () => {
  const sick = (from: string, to = from, extra: Partial<LeaveReq> = {}): LeaveReq => ({
    id: null,
    userId: 'p11',
    type: 'SICK',
    from,
    to,
    half: null,
    urgency: 'REGULAR',
    status: 'DRAFT',
    appliedOn: null,
    seq: '',
    hasCertificate: false,
    excused: false,
    rules: null,
    ...extra,
  });

  it('a single sick day needs no approval', () => {
    expect(noApproval(W, sick('2026-11-25'))).toBe(true);
  });

  it('days next to another sick leave count together, across a weekend', () => {
    // p11 has sick leave on Mon 2026-11-16; Fri 2026-11-13 is adjacent over the weekend.
    expect(noApproval(W, sick('2026-11-13'))).toBe(false);
    expect(noApproval(W, sick('2026-11-17'))).toBe(false);
    expect(noApproval(W, sick('2026-11-18'))).toBe(true);
    expect(noApproval(W, sick('2026-11-16'))).toBe(false); // already covered
  });

  it('respects sickFree, the balance and the type', () => {
    const generous = world();
    generous.rules.sickFree = 2;
    expect(noApproval(generous, sick('2026-11-13'))).toBe(true);
    expect(noApproval(W, sick('2026-11-25', '2026-11-26'))).toBe(false);
    expect(noApproval(W, sick('2026-11-25', '2026-11-25', { type: 'CASUAL' }))).toBe(false);
    expect(
      noApproval(
        world({
          openings: [
            {
              userId: 'p11',
              year: 2026,
              type: 'SICK',
              entitledDays: 1,
              openingUsedDays: 0,
              carriedDays: 0,
            },
          ],
        }),
        sick('2026-11-25'),
      ),
    ).toBe(false);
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

  it('flags a missing medical certificate and the yearly balance', () => {
    const w = world();
    const r: LeaveReq = {
      ...req('h3'),
      id: 'x2',
      from: '2026-11-25',
      to: '2026-11-26',
      appliedOn: '2026-11-25',
      seq: '9999',
    };
    (w.requests as LeaveReq[]).push(r);
    expect(policyBreaks(w, r)).toEqual([
      'No medical certificate. 2 or more sick days in a row need a medical certificate.',
    ]);
    expect(policyBreaks(w, { ...r, hasCertificate: true })).toEqual([]);
    const tight = world({
      openings: [
        {
          userId: 'p01',
          year: 2026,
          type: 'SICK',
          entitledDays: 3,
          openingUsedDays: 0,
          carriedDays: 0,
        },
      ],
    });
    (tight.requests as LeaveReq[]).push({ ...r, hasCertificate: true });
    expect(policyBreaks(tight, { ...r, hasCertificate: true })).toEqual([
      '1 day over the yearly balance.',
    ]);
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
        sickFree: 1.5,
        entitlement: { ...rules.entitlement, ANNUAL: 400 },
      }),
    ).toEqual({
      ftANNUAL: 'Enter 0 to 365, in half day steps.',
      sickFree: 'Enter a whole number from 0 to 365.',
    });
    expect(
      validateRules({ ...rules, maxCasualPerMonth: 2.5, trial: { PROBATION: 0.25, INTERN: 3 } }),
    ).toEqual({
      trPROBATION: 'Enter 0 to 365, in half day steps.',
    });
  });

  it('diffs fields and notes into the change log and confirm text', () => {
    const next = { ...clone(rules), sickCert: 3, maxCasualPerMonth: 2.5 };
    const d = diffRules(rules, ['Old note'], next, ['  New note ', '']);
    expect(hasChanges(d)).toBe(true);
    expect(rulesConfirmText(d)).toBe(
      'Sick leave: medical certificate needed from: 2 to 3. Casual leave in a month: 2 to 2.5. Good to know notes change. Leave balances update now. Leave that is already decided does not change.',
    );
    expect(ruleChangeLines(d)).toEqual([
      {
        rule: 'Sick leave: medical certificate needed from',
        before: '2',
        after: '3',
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
      '1 day of sick leave does not need any approval.',
      '2 or more sick days in a row need a medical certificate.',
      'Weekends and public holidays are not counted.',
      'A request outside these rules is not blocked. HR reviews it.',
    ]);
    expect(goodToKnow({ ...rules, sickFree: 3, sickCert: 1 }, ['Note.'], true, 'Admin')).toEqual([
      'Up to 3 days off for sickness in a row do not need any approval.',
      'Sick leave needs a medical certificate.',
      'Weekends and public holidays are not counted.',
      'A request outside these rules is not blocked. Admin reviews it. Days over your paid leave are normally without pay.',
      'Note.',
    ]);
    expect(ruleLines({ sickFree: 0, sickCert: 0 }, false, 'HR')).toHaveLength(2);
  });
});
