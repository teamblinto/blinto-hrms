import { Role } from '../../database/enums';
import { ALL_PERMISSIONS, Permission } from './permission';
import {
  assignableRoles,
  canAssignRole,
  effectivePermissionsFor,
  outranks,
  roleHasEveryPermission,
  roleHasPermission,
  ROLE_PERMISSIONS,
} from './role-permissions';

describe('role permissions registry', () => {
  it('defines permissions for every role', () => {
    for (const role of Object.values(Role)) {
      expect(ROLE_PERMISSIONS[role]).toBeDefined();
    }
  });

  it('grants an administrator every permission', () => {
    expect(roleHasEveryPermission(Role.ADMIN, ALL_PERMISSIONS)).toBe(true);
  });

  it('gives an administrator every leave and team capability HR has, and keeps it', () => {
    // Whatever HR may do with leave and teams, an administrator may do too -- by default
    // and after any override, since an administrator's permissions cannot be narrowed.
    const leaveAndTeams = ROLE_PERMISSIONS[Role.HR].filter(
      (permission) => permission.startsWith('leave:') || permission.startsWith('team:'),
    );

    expect(leaveAndTeams).toEqual(
      expect.arrayContaining([
        Permission.LEAVE_APPROVE,
        Permission.LEAVE_READ_ANY,
        Permission.TEAM_MANAGE,
      ]),
    );

    for (const permission of ROLE_PERMISSIONS[Role.HR]) {
      expect(roleHasPermission(Role.ADMIN, permission)).toBe(true);
    }

    const narrowed = effectivePermissionsFor({
      role: Role.ADMIN,
      permissionOverrides: [
        { permission: Permission.TEAM_MANAGE, granted: false },
        { permission: Permission.LEAVE_APPROVE, granted: false },
      ],
    });

    expect(narrowed).toEqual(expect.arrayContaining(leaveAndTeams));
  });

  it('lets every role read its own profile', () => {
    for (const role of Object.values(Role)) {
      expect(roleHasPermission(role, Permission.USER_READ_SELF)).toBe(true);
    }
  });

  it('withholds the organisation structure from HR', () => {
    // People management is HR's -- admitting, levelling, disabling, offboarding -- each
    // bounded by the level rules tested below. Departments and designations are not:
    // those are the shape of the organisation rather than the people in it.
    expect(roleHasPermission(Role.HR, Permission.CONFIG_ORGANIZATION)).toBe(false);
  });

  it('confines an employee to their own record', () => {
    expect(roleHasPermission(Role.EMPLOYEE, Permission.USER_READ_SELF)).toBe(true);
    expect(roleHasPermission(Role.EMPLOYEE, Permission.ATTENDANCE_SELF)).toBe(true);
    expect(roleHasPermission(Role.EMPLOYEE, Permission.LEAVE_SELF)).toBe(true);

    expect(roleHasPermission(Role.EMPLOYEE, Permission.USER_LIST)).toBe(false);
    expect(roleHasPermission(Role.EMPLOYEE, Permission.USER_READ_ANY)).toBe(false);
    expect(roleHasPermission(Role.EMPLOYEE, Permission.LEAVE_APPROVE)).toBe(false);
    expect(roleHasPermission(Role.EMPLOYEE, Permission.ATTENDANCE_CORRECT)).toBe(false);
  });

  it('gives HR the operational capabilities but not the whole of account control', () => {
    expect(roleHasPermission(Role.HR, Permission.LEAVE_APPROVE)).toBe(true);
    expect(roleHasPermission(Role.HR, Permission.ATTENDANCE_CORRECT)).toBe(true);
    expect(roleHasPermission(Role.HR, Permission.CONFIG_HOLIDAYS)).toBe(true);
    // People management: admitting, levelling up to HR, and offboarding.
    expect(roleHasPermission(Role.HR, Permission.SIGNUP_APPROVE)).toBe(true);
    expect(roleHasPermission(Role.HR, Permission.USER_MANAGE_ROLES)).toBe(true);
    expect(roleHasPermission(Role.HR, Permission.USER_DELETE)).toBe(true);
    expect(roleHasPermission(Role.HR, Permission.USER_MANAGE_STATUS)).toBe(true);

    expect(roleHasPermission(Role.HR, Permission.CONFIG_ORGANIZATION)).toBe(false);
  });

  it('requires all listed permissions, not merely one', () => {
    expect(
      roleHasEveryPermission(Role.HR, [Permission.USER_LIST, Permission.CONFIG_ORGANIZATION]),
    ).toBe(false);
    expect(roleHasEveryPermission(Role.HR, [Permission.USER_LIST, Permission.USER_READ_ANY])).toBe(
      true,
    );
  });

  it('lets HR adjust an entitlement but not state what was already taken', () => {
    /*
     * Two capabilities that look like one and are not.
     *
     * An adjustment grants or corrects an entitlement -- "you are owed two more days" -- and
     * is HR's ordinary work. Recording leave already taken before this system existed is a
     * claim about the past that silently reduces what somebody has left and that nothing in
     * the system can check against anything. That one is an administrator's.
     *
     * HR is refused by omission rather than by a rule: ADMIN is `ALL_PERMISSIONS` and HR's
     * set is written out by hand, so a new capability reaches the administrator and nobody
     * else. This is the assertion that fails if somebody ever adds it to HR's list.
     */
    expect(roleHasPermission(Role.HR, Permission.LEAVE_MANAGE_BALANCE)).toBe(true);
    expect(roleHasPermission(Role.HR, Permission.LEAVE_SET_OPENING_BALANCE)).toBe(false);
    expect(roleHasPermission(Role.ADMIN, Permission.LEAVE_SET_OPENING_BALANCE)).toBe(true);
    expect(roleHasPermission(Role.EMPLOYEE, Permission.LEAVE_SET_OPENING_BALANCE)).toBe(false);
  });

  it('reserves setting an allowance by hand for administrators', () => {
    /*
     * The third control over the same card, and the furthest-reaching of them. An adjustment
     * corrects an entitlement by a few days; this replaces the allowance itself, so the
     * employee's terms of employment stop following the leave type until somebody clears it.
     *
     * Refused to HR by omission, exactly as the opening figure is: ADMIN is
     * `ALL_PERMISSIONS` and HR's set is written out by hand. This is the assertion that fails
     * if somebody ever adds it to that list.
     */
    expect(roleHasPermission(Role.ADMIN, Permission.LEAVE_SET_ALLOCATION)).toBe(true);
    expect(roleHasPermission(Role.HR, Permission.LEAVE_SET_ALLOCATION)).toBe(false);
    expect(roleHasPermission(Role.EMPLOYEE, Permission.LEAVE_SET_ALLOCATION)).toBe(false);
  });

  it('lets everybody answer a poll, and only managers ask one', () => {
    /*
     * The split a poll depends on. Voting is held by every role, because a poll put to the
     * organisation that its own employees could not answer would measure nothing -- and a
     * board where only HR could vote would report HR's opinion as the workforce's.
     *
     * Asking is separate, and sits with HR alongside the other internal communications.
     */
    expect(roleHasPermission(Role.EMPLOYEE, Permission.POLL_VOTE)).toBe(true);
    expect(roleHasPermission(Role.HR, Permission.POLL_VOTE)).toBe(true);
    expect(roleHasPermission(Role.ADMIN, Permission.POLL_VOTE)).toBe(true);

    expect(roleHasPermission(Role.EMPLOYEE, Permission.POLL_MANAGE)).toBe(false);
    expect(roleHasPermission(Role.HR, Permission.POLL_MANAGE)).toBe(true);
    expect(roleHasPermission(Role.ADMIN, Permission.POLL_MANAGE)).toBe(true);
  });

  it('lets every role see the workforce board, but only managers read a colleague', () => {
    // These were once one capability. Because the board is shown to everyone, that made
    // every employee able to read anybody's arrival times; keeping them apart is the fix,
    // and this is the assertion that would fail if they were ever merged again.
    //
    // The split is what the employee dashboard reads to decide whether to send today's late
    // arrivals: the board goes to everybody, the list of who was late does not. Merging the
    // two would put every colleague's lateness back on every employee's screen.
    expect(roleHasPermission(Role.EMPLOYEE, Permission.ATTENDANCE_BOARD)).toBe(true);
    expect(roleHasPermission(Role.EMPLOYEE, Permission.ATTENDANCE_READ_ANY)).toBe(false);
    expect(roleHasPermission(Role.HR, Permission.ATTENDANCE_READ_ANY)).toBe(true);
  });

  describe('assignable access levels', () => {
    it('lets an administrator grant every level', () => {
      expect(assignableRoles(Role.ADMIN)).toEqual([Role.ADMIN, Role.HR, Role.EMPLOYEE]);
    });

    it('lets HR grant up to its own level, but never admin', () => {
      expect(assignableRoles(Role.HR)).toEqual([Role.HR, Role.EMPLOYEE]);
      expect(canAssignRole(Role.HR, Role.HR)).toBe(true);
      expect(canAssignRole(Role.HR, Role.EMPLOYEE)).toBe(true);
      expect(canAssignRole(Role.HR, Role.ADMIN)).toBe(false);
    });

    it('lets an employee grant their own level and nothing above it', () => {
      // The same rule as HR, one level down. It only matters once an administrator hands
      // an employee the "change access levels" switch -- without it that switch would be
      // granted and every level still refused.
      expect(assignableRoles(Role.EMPLOYEE)).toEqual([Role.EMPLOYEE]);
      expect(canAssignRole(Role.EMPLOYEE, Role.EMPLOYEE)).toBe(true);
      expect(canAssignRole(Role.EMPLOYEE, Role.HR)).toBe(false);
      expect(canAssignRole(Role.EMPLOYEE, Role.ADMIN)).toBe(false);
    });

    it('stops HR from demoting an administrator', () => {
      // The controller asks twice: once for the level being granted, once for the level
      // the account already holds. This is the second question, and it is the one that
      // matters -- a level HR cannot grant is one it cannot take away either, or HR could
      // demote every administrator and then promote itself.
      expect(canAssignRole(Role.HR, Role.ADMIN)).toBe(false);
      expect(canAssignRole(Role.ADMIN, Role.ADMIN)).toBe(true);
    });

    it('never lets a role grant a level above its own', () => {
      // Stated as a property rather than three examples, so a role added later has to
      // satisfy it too.
      const rank: Record<Role, number> = { [Role.ADMIN]: 3, [Role.HR]: 2, [Role.EMPLOYEE]: 1 };

      for (const actor of Object.values(Role)) {
        for (const granted of assignableRoles(actor)) {
          expect(rank[granted]).toBeLessThanOrEqual(rank[actor]);
        }
      }
    });
  });

  describe('seniority, for enabling and disabling', () => {
    it('lets an administrator act on HR and employees', () => {
      expect(outranks(Role.ADMIN, Role.HR)).toBe(true);
      expect(outranks(Role.ADMIN, Role.EMPLOYEE)).toBe(true);
    });

    it('lets HR act on employees only', () => {
      expect(outranks(Role.HR, Role.EMPLOYEE)).toBe(true);
      expect(outranks(Role.HR, Role.ADMIN)).toBe(false);
    });

    it('never lets anybody act on a peer', () => {
      // The difference from `canAssignRole`, which deliberately does allow acting at your
      // own level. Switching off an account at your own level is the move that wins an
      // argument, so two administrators cannot lock each other out and HR cannot disable
      // the colleague who would undo it.
      for (const role of Object.values(Role)) {
        expect(outranks(role, role)).toBe(false);
      }
    });

    it('gives an employee no one to act on', () => {
      for (const role of Object.values(Role)) {
        expect(outranks(Role.EMPLOYEE, role)).toBe(false);
      }
    });

    it('is strictly stronger than being able to grant the level', () => {
      /*
       * Stated as a property, because the two rules are one refactor away from being
       * merged. Anything you may disable, you may also grant -- but not the reverse: HR
       * may grant HR without being able to disable one.
       */
      for (const actor of Object.values(Role)) {
        for (const target of Object.values(Role)) {
          if (outranks(actor, target)) {
            expect(canAssignRole(actor, target)).toBe(true);
          }
        }
      }

      expect(canAssignRole(Role.HR, Role.HR)).toBe(true);
      expect(outranks(Role.HR, Role.HR)).toBe(false);
    });
  });
});

describe('effective permissions', () => {
  it('is the role alone when nothing has been overridden', () => {
    // Compared as sets: the resolved list is in catalogue order, the role's is in its own.
    // HR also carries the report-scoped approval, which `leave:approve` implies -- whoever
    // may decide everybody's leave may certainly decide their own reports'.
    expect(new Set(effectivePermissionsFor({ role: Role.HR }))).toEqual(
      new Set([...ROLE_PERMISSIONS[Role.HR], Permission.LEAVE_APPROVE_REPORTS]),
    );
    expect(
      new Set(effectivePermissionsFor({ role: Role.EMPLOYEE, permissionOverrides: [] })),
    ).toEqual(new Set(ROLE_PERMISSIONS[Role.EMPLOYEE]));
  });

  it('gives a manager the approval of their own reports, and nothing wider', () => {
    /*
     * The capability that makes the whole hierarchy work, and it is derived rather than
     * granted: naming somebody's manager is the single act that produces it. An override row
     * would have to be written and cleaned up alongside, and the day the two disagreed
     * somebody would keep an approval queue for a report they no longer have.
     */
    const manager = effectivePermissionsFor({
      role: Role.EMPLOYEE,
      reports: [{ id: 'report-1' }],
    });

    expect(manager).toContain(Permission.LEAVE_APPROVE_REPORTS);
    expect(manager).not.toContain(Permission.LEAVE_APPROVE);
    expect(manager).not.toContain(Permission.LEAVE_READ_ANY);
  });

  it('takes the queue away when the last report moves elsewhere', () => {
    expect(
      effectivePermissionsFor({
        role: Role.EMPLOYEE,
        reports: [],
      }),
    ).not.toContain(Permission.LEAVE_APPROVE_REPORTS);
    expect(effectivePermissionsFor({ role: Role.EMPLOYEE })).not.toContain(
      Permission.LEAVE_APPROVE_REPORTS,
    );
  });

  it('narrows an HR user who manages people to their reports when their wider approval is revoked', () => {
    // The implications are applied after the overrides on purpose. The other order would let
    // managing somebody quietly restore the capability an administrator had just taken away.
    const narrowed = effectivePermissionsFor({
      role: Role.HR,
      permissionOverrides: [{ permission: Permission.LEAVE_APPROVE, granted: false }],
      reports: [{ id: 'report-1' }],
    });

    expect(narrowed).not.toContain(Permission.LEAVE_APPROVE);
    expect(narrowed).toContain(Permission.LEAVE_APPROVE_REPORTS);
  });

  it('adds a grant to a role that lacks it and removes a revocation from one that has it', () => {
    const employee = effectivePermissionsFor({
      role: Role.EMPLOYEE,
      permissionOverrides: [{ permission: Permission.LEAVE_APPROVE, granted: true }],
    });
    const hr = effectivePermissionsFor({
      role: Role.HR,
      permissionOverrides: [{ permission: Permission.CONFIG_ATTENDANCE_POLICY, granted: false }],
    });

    expect(employee).toContain(Permission.LEAVE_APPROVE);
    // And nothing else moved.
    expect(employee).not.toContain(Permission.USER_LIST);
    expect(hr).not.toContain(Permission.CONFIG_ATTENDANCE_POLICY);
    expect(hr).toContain(Permission.LEAVE_APPROVE);
  });

  it('never narrows an administrator', () => {
    // A row left behind by an earlier role, or a crafted one: ignored, not honoured.
    expect(
      effectivePermissionsFor({
        role: Role.ADMIN,
        permissionOverrides: [{ permission: Permission.PERMISSION_MANAGE, granted: false }],
      }),
    ).toEqual(ALL_PERMISSIONS);
  });

  it('keeps permission management with administrators by default', () => {
    expect(roleHasPermission(Role.HR, Permission.PERMISSION_MANAGE)).toBe(false);
    expect(roleHasPermission(Role.EMPLOYEE, Permission.PERMISSION_MANAGE)).toBe(false);
    expect(roleHasPermission(Role.ADMIN, Permission.PERMISSION_MANAGE)).toBe(true);
  });

  it('gives HR the late report and the Telegram split to administrators', () => {
    // Two capabilities carved out of older ones. The late card is what HR already saw, so
    // it stays; the bot credentials were part of the organisation settings HR never had.
    expect(roleHasPermission(Role.HR, Permission.ATTENDANCE_LATE_REPORT)).toBe(true);
    expect(roleHasPermission(Role.EMPLOYEE, Permission.ATTENDANCE_LATE_REPORT)).toBe(false);
    expect(roleHasPermission(Role.HR, Permission.CONFIG_TELEGRAM)).toBe(false);
    expect(roleHasPermission(Role.HR, Permission.CONFIG_SETTINGS)).toBe(false);
  });
});
