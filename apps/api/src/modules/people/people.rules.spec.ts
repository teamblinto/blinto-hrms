import type { Actor } from '@repo/domain';
import { PASSWORD_RULE } from '@repo/types';

import { randomPassword } from './people-admin';
import {
  applyEmployment,
  END_DATE_MESSAGE,
  isLeadCandidate,
  reportsOf,
  splitFullName,
  trialEndsOnFor,
} from './people.rules';

const TODAY = '2026-12-02';

describe('splitFullName', () => {
  it.each([
    ['Ada Lovelace', 'Ada', 'Lovelace'],
    ['  Ada   King  Lovelace ', 'Ada', 'King Lovelace'],
    ['Plato', 'Plato', ''],
  ])('%j', (input, firstName, lastName) => {
    expect(splitFullName(input)).toEqual({ firstName, lastName });
  });
});

describe('trialEndsOnFor', () => {
  it('is null for full time, whatever is given', () => {
    expect(trialEndsOnFor('FULL_TIME', '2027-01-01', TODAY)).toBeNull();
  });

  it('keeps a given end date and defaults to threeMonths(from)', () => {
    expect(trialEndsOnFor('INTERN', '2027-01-15', TODAY)).toBe('2027-01-15');
    expect(trialEndsOnFor('PROBATION', null, '2026-11-30')).toBe('2027-03-01'); // JS month overflow, as people.js:8;
  });
});

describe('applyEmployment', () => {
  const probation = {
    employmentType: 'PROBATION' as const,
    employmentTypeSince: '2026-09-01',
    trialEndsOn: '2026-11-30',
    joinedOn: '2026-09-01',
  };

  it('probation → full time records the previous trial ending yesterday', () => {
    const r = applyEmployment(
      probation,
      { employmentType: 'FULL_TIME', joinedOn: '2026-09-01', trialEndsOn: '2026-11-30' },
      TODAY,
    );

    expect(r.error).toBeNull();
    expect(r.state).toEqual({
      employmentType: 'FULL_TIME',
      employmentTypeSince: TODAY,
      trialEndsOn: null,
      joinedOn: '2026-09-01',
    });
    expect(r.change).toEqual({
      fromType: 'PROBATION',
      toType: 'FULL_TIME',
      previousSince: '2026-09-01',
      previousEndsOn: '2026-12-01',
      effectiveOn: TODAY,
    });
  });

  it('full time → intern has no previous end and defaults the new end to threeMonths(today)', () => {
    const full = { ...probation, employmentType: 'FULL_TIME' as const, trialEndsOn: null };
    const r = applyEmployment(
      full,
      { employmentType: 'INTERN', joinedOn: '2026-09-01', trialEndsOn: null },
      TODAY,
    );

    expect(r.change?.previousEndsOn).toBeNull();
    expect(r.state.trialEndsOn).toBe('2027-03-01');
  });

  it('a dates-only edit keeps history and moves an unchanged since with the joining date', () => {
    const r = applyEmployment(
      probation,
      { employmentType: 'PROBATION', joinedOn: '2026-09-08', trialEndsOn: undefined },
      TODAY,
    );

    expect(r.change).toBeNull();
    expect(r.state).toEqual({
      ...probation,
      joinedOn: '2026-09-08',
      employmentTypeSince: '2026-09-08',
    });
  });

  it('keeps a since that came from an earlier change', () => {
    const r = applyEmployment(
      { ...probation, employmentTypeSince: '2026-10-01' },
      { employmentType: 'PROBATION', joinedOn: '2026-08-01', trialEndsOn: '2026-12-31' },
      TODAY,
    );

    expect(r.state.employmentTypeSince).toBe('2026-10-01');
    expect(r.state.trialEndsOn).toBe('2026-12-31');
  });

  it('refuses an end date on or before the joining date', () => {
    const r = applyEmployment(
      probation,
      { employmentType: 'PROBATION', joinedOn: '2026-09-01', trialEndsOn: '2026-09-01' },
      TODAY,
    );

    expect(r.error).toBe(END_DATE_MESSAGE);
  });
});

describe('isLeadCandidate', () => {
  const dept = { id: 'd1', leadUserId: 'lead' };
  const base = {
    id: 'p',
    departmentId: 'd1',
    employmentType: 'FULL_TIME' as const,
    joinedOn: '2026-01-01',
  };

  it('accepts a full time member who joined and leads nothing', () => {
    expect(isLeadCandidate(base, dept, new Set(['lead']), TODAY)).toBe(true);
  });

  it.each([
    ['another department', { departmentId: 'd2' }],
    ['a trial', { employmentType: 'PROBATION' as const }],
    ['the current lead', { id: 'lead' }],
    ['not joined yet', { joinedOn: '2026-12-03' }],
  ])('refuses %s', (_label, patch) => {
    expect(isLeadCandidate({ ...base, ...patch }, dept, new Set(['lead']), TODAY)).toBe(false);
  });

  it('refuses someone who leads another department', () => {
    expect(isLeadCandidate(base, dept, new Set(['lead', 'p']), TODAY)).toBe(false);
  });
});

describe('reportsOf', () => {
  const staff = [
    { id: 'me', departmentId: 'd1' },
    { id: 'a', departmentId: 'd1' },
    { id: 'b', departmentId: 'd2' },
  ];
  const actor = (role: Actor['role'], leadsDepartmentId: string | null = null): Actor => ({
    id: 'me',
    role,
    departmentId: 'd1',
    leadsDepartmentId,
  });

  it('managers get everyone but themselves, even when they also lead', () => {
    expect(reportsOf(actor('HR', 'd1'), staff).map((p) => p.id)).toEqual(['a', 'b']);
  });

  it('a lead gets their department', () => {
    expect(reportsOf(actor('EMPLOYEE', 'd1'), staff).map((p) => p.id)).toEqual(['a']);
  });

  it('anyone else gets nobody', () => {
    expect(reportsOf(actor('EMPLOYEE'), staff)).toEqual([]);
  });
});

describe('randomPassword', () => {
  it('is 16 characters and satisfies PASSWORD_RULE', () => {
    for (let i = 0; i < 50; i += 1) {
      const value = randomPassword();
      expect(value).toHaveLength(16);
      expect(PASSWORD_RULE.test(value)).toBe(true);
    }
  });
});
