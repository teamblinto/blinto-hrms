import type { PermissionSwitch, UserPermissions } from '@repo/types';
import { describe, expect, it } from 'vitest';

import {
  changesFor,
  resetChanges,
  switchException,
  switchIsDefault,
  switchState,
} from './permission-draft';

const APPROVE: PermissionSwitch = {
  id: 'leave-approve',
  label: 'Approve',
  description: '',
  permissions: ['leave:approve'],
};

/** Two capabilities behind one switch, which is where the per-capability rule matters. */
const OVERRIDE: PermissionSwitch = {
  id: 'leave-override',
  label: 'Override',
  description: '',
  permissions: ['leave:set:allocation', 'leave:set:opening-balance'],
};

const EMPLOYEE_ON_DEFAULTS: UserPermissions = {
  userId: 'u1',
  role: 'EMPLOYEE',
  effective: ['user:read:self', 'leave:self'],
  overrides: [],
};

describe('the permission draft', () => {
  it('reads a switch as on only when every capability behind it is held', () => {
    const half: UserPermissions = {
      ...EMPLOYEE_ON_DEFAULTS,
      effective: ['leave:set:allocation'],
    };

    expect(switchState(half, new Map(), OVERRIDE)).toBe(false);
    expect(
      switchState(
        { ...half, effective: ['leave:set:allocation', 'leave:set:opening-balance'] },
        new Map(),
        OVERRIDE,
      ),
    ).toBe(true);
  });

  it('lets the draft answer before the stored state', () => {
    expect(switchState(EMPLOYEE_ON_DEFAULTS, new Map([['leave-approve', true]]), APPROVE)).toBe(
      true,
    );
  });

  it('knows what the role would give by default', () => {
    expect(switchIsDefault('HR', APPROVE)).toBe(true);
    expect(switchIsDefault('EMPLOYEE', APPROVE)).toBe(false);
    // Not even HR: both halves are an administrator's.
    expect(switchIsDefault('HR', OVERRIDE)).toBe(false);
  });

  it('names the stored decision, from the overrides rather than the draft', () => {
    const granted: UserPermissions = {
      ...EMPLOYEE_ON_DEFAULTS,
      overrides: [{ permission: 'leave:approve', granted: true }],
    };
    const revoked: UserPermissions = {
      ...EMPLOYEE_ON_DEFAULTS,
      role: 'HR',
      overrides: [{ permission: 'leave:approve', granted: false }],
    };

    expect(switchException(EMPLOYEE_ON_DEFAULTS, APPROVE)).toBeNull();
    expect(switchException(granted, APPROVE)).toBe('granted');
    expect(switchException(revoked, APPROVE)).toBe('revoked');
  });

  it('writes an override only where the wish differs from the role', () => {
    // An employee switched on: a grant, because the role never had it.
    expect(changesFor(EMPLOYEE_ON_DEFAULTS, new Map([['leave-approve', true]]), [APPROVE])).toEqual(
      [{ permission: 'leave:approve', granted: true }],
    );

    // HR switched off: a revocation, because the role has it.
    const hr: UserPermissions = { ...EMPLOYEE_ON_DEFAULTS, role: 'HR' };
    expect(changesFor(hr, new Map([['leave-approve', false]]), [APPROVE])).toEqual([
      { permission: 'leave:approve', granted: false },
    ]);

    // HR switched back on after a revocation: the override is forgotten, not rewritten.
    expect(changesFor(hr, new Map([['leave-approve', true]]), [APPROVE])).toEqual([
      { permission: 'leave:approve', granted: null },
    ]);
  });

  it('sends one change per capability behind a switch', () => {
    expect(
      changesFor(EMPLOYEE_ON_DEFAULTS, new Map([['leave-override', true]]), [OVERRIDE]),
    ).toEqual([
      { permission: 'leave:set:allocation', granted: true },
      { permission: 'leave:set:opening-balance', granted: true },
    ]);
  });

  it('resets by forgetting every stored override', () => {
    expect(
      resetChanges({
        ...EMPLOYEE_ON_DEFAULTS,
        overrides: [
          { permission: 'leave:approve', granted: true },
          { permission: 'attendance:read:any', granted: true },
        ],
      }),
    ).toEqual([
      { permission: 'leave:approve', granted: null },
      { permission: 'attendance:read:any', granted: null },
    ]);
  });
});
