import type { AuthenticatedUser, Permission, PersonSummary, SessionUser } from '@repo/types';

import type { UserEntity } from '../../database/entities';

/**
 * The single boundary between a persisted user row and anything that leaves the process.
 *
 * Routing every response through here is what guarantees `passwordHash` and the lockout
 * counters are never serialised by accident.
 */

/**
 * Anything user-shaped that a mapper can read: a loaded entity, or the request principal,
 * which is the same row with its credentials removed.
 */
export type MappableUser = Omit<UserEntity, 'passwordHash' | 'sessions'> & {
  /**
   * Present when the caller holds a loaded row; absent on the request principal, which
   * carries {@link MappableUser.hasPassword} instead. Serialised by neither.
   */
  passwordHash?: string | null;
  hasPassword?: boolean;
};

/** Joined relations the richer mappings need. Absent when the caller did not load them. */
export interface UserRelations {
  /** Shift start from the attendance policy in force, e.g. "08:30". */
  shiftStartTime?: string | null;
}

export function fullName(user: Pick<MappableUser, 'firstName' | 'lastName'>): string {
  return `${user.firstName} ${user.lastName}`.trim();
}

/** The compact shape used in tables, rosters, and beside avatars. */
export function toPersonSummary(user: MappableUser): PersonSummary {
  return {
    id: user.id,
    employeeId: user.employeeId,
    employeeCode: user.employeeCode,
    firstName: user.firstName,
    lastName: user.lastName,
    fullName: fullName(user),
    designation: user.designation?.name ?? null,
    department: user.department?.name ?? null,
    avatarUrl: user.avatarUrl,
  };
}

/**
 * The full profile. `shiftStartTime` is resolved from the attendance policy rather than
 * stored on the user, so it is passed in by callers that have looked it up.
 */
export function toAuthenticatedUser(
  user: MappableUser,
  relations: UserRelations = {},
): AuthenticatedUser {
  return {
    ...toPersonSummary(user),
    email: user.email,
    phone: user.phone,
    role: user.role,
    status: user.status,
    departmentId: user.departmentId,
    designationId: user.designationId,
    managerUserId: user.managerUserId,
    // Null when the relation was not loaded, exactly like the employee type beside it: a
    // list query does not pay for the join, and the screens that show the reporting line ask
    // for one employee.
    managerName: user.manager ? fullName(user.manager) : null,
    joinedOn: user.joinedOn,
    employeeTypeId: user.employeeTypeId,
    // Null when the relation was not loaded, which every list query deliberately avoids
    // paying for. Screens that need the name ask for one employee.
    employeeTypeName: user.employeeType?.name ?? null,
    employmentDurationMonths: user.employmentDurationMonths,
    employmentPeriodEndDate: user.employmentPeriodEndDate,
    annualLeaveEligibleFrom: user.annualLeaveEligibleFrom,
    // The presence of a chat id, not the id: a screen needs to know whether reminders are
    // connected, and nothing anywhere needs the address they are delivered to.
    telegramLinked: user.telegramChatId !== null && user.telegramChatId !== undefined,
    telegramUsername: user.telegramUsername ?? null,
    lastLoginAt: user.lastLoginAt?.toISOString() ?? null,
    createdAt: user.createdAt.toISOString(),
    shiftStartTime: relations.shiftStartTime ?? null,
    mustChangePassword: user.mustChangePassword,
    // Two ways in, and the profile screen has to word itself for whichever the reader has.
    hasPassword: user.hasPassword ?? Boolean(user.passwordHash),
    hasGoogle: user.googleSub !== null,
    // Almost always null. It is non-null only on the two responses that deliberately
    // return a removed employee -- the offboarding call itself, and the removed-employee
    // list -- because every ordinary query filters those rows out before they get here.
    deletedAt: user.deletedAt?.toISOString() ?? null,
  };
}

/**
 * The profile as the session endpoints describe it: the person plus what they may do.
 *
 * The permissions are passed in rather than resolved here, because the mapper cannot know
 * whether the caller loaded the overrides -- the request principal already carries the
 * resolved list, and a sign-in has to fetch it. Either way the list that leaves is the
 * effective one, so the client never sees a role and works out the rest.
 */
export function toSessionUser(
  user: MappableUser,
  permissions: readonly Permission[],
  relations: UserRelations = {},
): SessionUser {
  return { ...toAuthenticatedUser(user, relations), permissions: [...permissions] };
}
