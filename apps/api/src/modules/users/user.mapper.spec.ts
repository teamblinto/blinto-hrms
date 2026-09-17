import type { UserEntity } from '../../database/entities';
import { Role, UserStatus } from '../../database/enums';
import { Permission } from '../rbac/permission';
import {
  fullName,
  type MappableUser,
  toAuthenticatedUser,
  toPersonSummary,
  toSessionUser,
} from './user.mapper';

/**
 * A loaded row with every secret on it.
 *
 * Deliberately populated rather than left null: a mapper that drops a field it never
 * received proves nothing, and the whole point of these tests is that a real credential on a
 * real row does not come out the other side.
 */
function loaded(overrides: Partial<UserEntity> = {}): MappableUser {
  return {
    id: 'user-1',
    employeeId: 'BL-07',
    employeeCode: 'BLT-0007',
    email: 'rafsan@blinto.co',
    passwordHash: '$argon2id$v=19$m=65536,t=3,p=4$SECRETSALT$SECRETHASH',
    googleSub: 'google-subject-123',
    firstName: 'Rafsan',
    lastName: 'Zahid',
    phone: '+880 1700 000001',
    avatarUrl: null,
    joinedOn: '2024-03-30',
    employeeTypeId: null,
    employeeType: null,
    employmentDurationMonths: null,
    employmentPeriodStartDate: null,
    employmentPeriodEndDate: null,
    annualLeaveEligibleFrom: null,
    telegramChatId: '987654321',
    telegramUsername: 'rafsan',
    telegramLinkedAt: new Date('2026-01-01T00:00:00Z'),
    role: Role.EMPLOYEE,
    status: UserStatus.ACTIVE,
    departmentId: 'dept-1',
    designationId: 'desig-1',
    attendancePolicyId: null,
    teamId: null,
    mustChangePassword: false,
    approvedById: null,
    approvedAt: null,
    failedLoginAttempts: 4,
    lockedUntil: new Date('2026-09-01T00:00:00Z'),
    lastLoginAt: new Date('2026-09-15T02:30:00Z'),
    createdAt: new Date('2024-03-30T00:00:00Z'),
    updatedAt: new Date('2026-09-15T00:00:00Z'),
    deletedAt: null,
    department: { name: 'Engineering' },
    designation: { name: 'Backend Developer' },
    attendancePolicy: null,
    approvedBy: null,
    team: null,
    ...overrides,
  } as unknown as MappableUser & UserEntity;
}

/** Every field that must never cross the wire, whatever the mapper is asked for. */
const SECRETS = [
  'passwordHash',
  'failedLoginAttempts',
  'lockedUntil',
  'telegramChatId',
  'googleSub',
];

describe('the mapping boundary', () => {
  it('never serialises a credential or a lockout counter', () => {
    /*
     * The claim this module is built on: routing every response through here is what
     * guarantees a hash is never one careless spread away from a response body. Asserted
     * over the serialised output rather than the object, because that is what actually
     * reaches a client.
     */
    const user = loaded();

    for (const mapped of [
      toPersonSummary(user),
      toAuthenticatedUser(user),
      toSessionUser(user, [Permission.LEAVE_SELF]),
    ]) {
      const wire = JSON.stringify(mapped);

      for (const secret of SECRETS) {
        expect(wire).not.toContain(secret);
      }

      expect(wire).not.toContain('SECRETHASH');
      expect(wire).not.toContain('google-subject-123');
      // The chat id is the address somebody's phone notifications are delivered to.
      expect(wire).not.toContain('987654321');
    }
  });

  it('publishes whether Telegram is connected, never where to', () => {
    // What a screen needs is the fact, not the address: it words itself "connected as
    // @rafsan" and offers to disconnect.
    const connected = toAuthenticatedUser(loaded());

    expect(connected.telegramLinked).toBe(true);
    expect(connected.telegramUsername).toBe('rafsan');

    const disconnected = toAuthenticatedUser(loaded({ telegramChatId: null }));

    expect(disconnected.telegramLinked).toBe(false);
  });

  it('says a password exists without saying what it is', () => {
    // The profile screen offers "set" or "change" on the strength of this boolean.
    expect(toAuthenticatedUser(loaded()).hasPassword).toBe(true);
    expect(toAuthenticatedUser(loaded({ passwordHash: null })).hasPassword).toBe(false);
  });

  it('trusts the principal’s own flag when it carries no hash to read', () => {
    // The request principal has had its credentials stripped, so it answers this itself;
    // falling back to `Boolean(undefined)` would tell every signed-in user they have no
    // password and offer them "set" instead of "change".
    const principal = { ...loaded(), passwordHash: undefined, hasPassword: true };

    expect(toAuthenticatedUser(principal).hasPassword).toBe(true);
  });

  it('reports a linked Google account without publishing the subject claim', () => {
    expect(toAuthenticatedUser(loaded()).hasGoogle).toBe(true);
    expect(toAuthenticatedUser(loaded({ googleSub: null })).hasGoogle).toBe(false);
  });
});

describe('the compact person', () => {
  it('carries the names screens actually render', () => {
    const summary = toPersonSummary(loaded());

    expect(summary).toEqual({
      id: 'user-1',
      employeeId: 'BL-07',
      employeeCode: 'BLT-0007',
      firstName: 'Rafsan',
      lastName: 'Zahid',
      fullName: 'Rafsan Zahid',
      designation: 'Backend Developer',
      department: 'Engineering',
      avatarUrl: null,
    });
  });

  it('answers null for a relation nobody asked the database for', () => {
    // List queries deliberately do not pay for these joins, and a missing relation must read
    // as "not loaded" rather than crash the mapping.
    const summary = toPersonSummary(loaded({ department: null, designation: null }));

    expect(summary.department).toBeNull();
    expect(summary.designation).toBeNull();
  });

  it('trims a name with a missing half rather than leaving a hanging space', () => {
    expect(fullName({ firstName: 'Prince', lastName: '' })).toBe('Prince');
  });
});

describe('the session profile', () => {
  it('carries the resolved permissions, so a client never sees a role and guesses', () => {
    const session = toSessionUser(loaded(), [Permission.LEAVE_SELF, Permission.ATTENDANCE_SELF]);

    expect(session.permissions).toEqual([Permission.LEAVE_SELF, Permission.ATTENDANCE_SELF]);
    expect(session.role).toBe(Role.EMPLOYEE);
  });

  it('copies the list rather than handing out the caller’s array', () => {
    // The principal's permission list is shared across a request; a response that aliased it
    // would let a later mutation rewrite what was already sent.
    const permissions: Permission[] = [Permission.LEAVE_SELF];
    const session = toSessionUser(loaded(), permissions);

    permissions.push(Permission.USER_DELETE);

    expect(session.permissions).toEqual([Permission.LEAVE_SELF]);
  });
});
