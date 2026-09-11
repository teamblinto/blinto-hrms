import type { Role as ApiRole } from '@repo/types';

import type { Role } from '@/data/types';

/**
 * The three access levels, described rather than named.
 *
 * "Admin" and "HR" mean nothing to somebody deciding between them for the first time, so
 * each option says what the level lets a person do. Ordered most-privileged first, matching
 * the server's own ordering, so the two lists read the same way.
 *
 * Access level is not the job title. The directory calls the job title "Role", which is why
 * everything here is labelled "access level" instead -- two fields both called role, one of
 * which grants power, is how somebody ends up an administrator by accident.
 */
export const ACCESS_LEVELS: readonly { value: ApiRole; label: string; summary: string }[] = [
  {
    value: 'ADMIN',
    label: 'Admin — full access, manage accounts',
    summary: 'Everything HR can do, plus access levels, suspensions, and organisation settings.',
  },
  {
    value: 'HR',
    label: 'HR — approve leave, correct attendance',
    summary: 'Runs the workforce: approvals, attendance corrections, leave, and announcements.',
  },
  {
    value: 'EMPLOYEE',
    label: 'Employee — own records only',
    summary: 'Their own attendance and leave, and the shared calendar.',
  },
];

/**
 * Which levels the signed-in person may hand out.
 *
 * A deliberate mirror of `assignableRoles` in the API's `role-permissions.ts`, and the
 * server is the one that enforces it: every approval, level change, and removal is checked
 * there against the caller's own level, so a mistake here shows the wrong options rather
 * than granting anything.
 *
 * The rule is that nobody grants a level above their own: an administrator may grant all
 * three, HR may grant HR or Employee, and an employee may grant Employee. Whether the person
 * may change levels *at all* is a separate question -- the `user:manage:roles` capability --
 * which is why an employee has an answer here at all: once an administrator hands them that
 * switch, "their own level" is what it means.
 */
export function assignableAccessLevels(actor: Role): readonly (typeof ACCESS_LEVELS)[number][] {
  switch (actor) {
    case 'admin':
      return ACCESS_LEVELS;
    case 'hr':
      return ACCESS_LEVELS.filter((level) => level.value !== 'ADMIN');
    default:
      return ACCESS_LEVELS.filter((level) => level.value === 'EMPLOYEE');
  }
}

/**
 * Whether `actor` may change the level of somebody who currently holds `target`.
 *
 * The half that is easy to forget. HR may grant HR, so a naive check would let HR edit an
 * administrator and demote them -- and then promote itself. A level you cannot grant is one
 * you cannot take away, which is exactly what the server asks too.
 */
export function canManageAccessLevelOf(actor: Role, target: ApiRole): boolean {
  return assignableAccessLevels(actor).some((level) => level.value === target);
}

/** Seniority, mirroring `ROLE_RANK` in the API's `role-permissions.ts`. */
const RANK: Record<ApiRole, number> = { ADMIN: 3, HR: 2, EMPLOYEE: 1 };

const ACTOR_RANK: Record<Role, number> = { admin: 3, hr: 2, employee: 1 };

/**
 * Whether `actor` may enable or disable an account currently at `target`.
 *
 * Stricter than {@link canManageAccessLevelOf}, and deliberately not the same function.
 * Granting a level works at or below your own -- making somebody HR is a normal part of
 * HR's job. Switching an account off works strictly below your own: two HR colleagues must
 * not be able to lock each other out, and neither must two administrators.
 *
 * The server enforces it; this only decides whether to draw the control, so a mistake here
 * shows a button that returns a refusal rather than letting anything through.
 */
export function canManageAccountStateOf(actor: Role, target: ApiRole): boolean {
  return ACTOR_RANK[actor] > RANK[target];
}
