import type { FindOperator } from 'typeorm';

import { AudienceScope, Role, UserStatus } from '../../database/enums';
import { Permission } from '../rbac/permission';
import { NotificationAudienceService } from './notification-audience.service';

interface Row {
  id: string;
  role: Role;
  status: UserStatus;
  departmentId: string | null;
}

interface Override {
  userId: string;
  permission: Permission;
  granted: boolean;
}

function person(id: string, role: Role, overrides: Partial<Row> = {}): Row {
  return { id, role, status: UserStatus.ACTIVE, departmentId: null, ...overrides };
}

/**
 * Matches a TypeORM `where` against a row, understanding the `Not` used here.
 *
 * Takes `object` and widens once inside rather than asking the row type for an index
 * signature, which would let a fixture invent a column the entity does not have.
 */
function matches(where: Record<string, unknown>, candidate: object): boolean {
  const row = candidate as Record<string, unknown>;

  return Object.entries(where).every(([key, expected]) => {
    if (expected && typeof expected === 'object' && 'type' in expected) {
      const operator = expected as FindOperator<unknown>;

      return operator.type === 'not' ? row[key] !== operator.value : false;
    }

    return expected === row[key];
  });
}

function harnessFor(
  people: Row[],
  overrides: Override[] = [],
  route: { to: 'SELF'; userId: string } | { to: 'ADMIN' } | { to: 'HR' } = { to: 'HR' },
  managerUserId: string | null = null,
): NotificationAudienceService {
  return new NotificationAudienceService(
    {
      find: ({ where }: { where: Record<string, unknown> }) =>
        Promise.resolve(people.filter((row) => matches(where, row))),
    } as never,
    {
      find: ({ where }: { where: Record<string, unknown> }) =>
        Promise.resolve(overrides.filter((row) => row.permission === where.permission)),
    } as never,
    {
      routeLeaveFor: () => Promise.resolve(route),
      managerIdOf: () => Promise.resolve(managerUserId),
    } as never,
  );
}

const ADMIN = person('admin', Role.ADMIN);
const HR = person('hr', Role.HR);
const EMPLOYEE = person('employee', Role.EMPLOYEE);

describe('who holds a capability', () => {
  it('is the role defaults when nobody has been adjusted', async () => {
    const audience = harnessFor([ADMIN, HR, EMPLOYEE]);

    await expect(audience.holders(Permission.LEAVE_APPROVE)).resolves.toEqual(['admin', 'hr']);
  });

  it('follows an override rather than the role', async () => {
    /*
     * The rule that keeps a notification's audience in step with the guard. Once an
     * administrator can hand `leave:approve` to a team lead or take it from an HR colleague,
     * a role-based audience means the lead decides requests they were never told about and
     * the colleague is told about requests they can no longer open.
     */
    const audience = harnessFor(
      [ADMIN, HR, EMPLOYEE],
      [
        { userId: 'employee', permission: Permission.LEAVE_APPROVE, granted: true },
        { userId: 'hr', permission: Permission.LEAVE_APPROVE, granted: false },
      ],
    );

    await expect(audience.holders(Permission.LEAVE_APPROVE)).resolves.toEqual([
      'admin',
      'employee',
    ]);
  });

  it('never lets an override narrow an administrator', async () => {
    // The same rule the resolver applies: a row left behind by an earlier role must not
    // quietly remove somebody who holds everything.
    const audience = harnessFor(
      [ADMIN],
      [{ userId: 'admin', permission: Permission.LEAVE_APPROVE, granted: false }],
    );

    await expect(audience.holders(Permission.LEAVE_APPROVE)).resolves.toEqual(['admin']);
  });

  it('leaves out the person who caused the notification', async () => {
    const audience = harnessFor([ADMIN, HR]);

    await expect(audience.holders(Permission.LEAVE_APPROVE, 'hr')).resolves.toEqual(['admin']);
  });

  it('writes nothing to somebody who cannot sign in', async () => {
    // A suspended account has no use for a notification, and rows they will never read only
    // inflate the table.
    const audience = harnessFor([
      ADMIN,
      person('suspended', Role.HR, { status: UserStatus.SUSPENDED }),
    ]);

    await expect(audience.holders(Permission.LEAVE_APPROVE)).resolves.toEqual(['admin']);
  });
});

describe('who is told about a leave request', () => {
  it('is everybody who decides leave, and not the line manager', async () => {
    /*
     * The decision is HR's, so HR is who is asked. The manager is told too -- see the
     * overseers below -- but asking somebody for a decision they cannot give is the fastest
     * way to teach them to ignore the bell.
     */
    const audience = harnessFor([ADMIN, HR, EMPLOYEE], [], { to: 'HR' }, 'manager-1');

    await expect(audience.leaveApprovers('report-1')).resolves.toEqual(['admin', 'hr']);
  });

  it('is the administrators alone for the request of somebody who decides leave', async () => {
    // An HR user's own leave cannot be waved through by the colleague sitting next to them.
    const audience = harnessFor([ADMIN, HR, EMPLOYEE], [], { to: 'ADMIN' });

    await expect(audience.leaveApprovers('hr')).resolves.toEqual(['admin']);
  });

  it('tells only the person themselves when they are their own manager', async () => {
    // Nobody else has anything to do about it, so telling anybody else would be noise about a
    // decision they cannot take.
    const audience = harnessFor([ADMIN, HR], [], { to: 'SELF', userId: 'founder-1' });

    await expect(audience.leaveApprovers('founder-1')).resolves.toEqual(['founder-1']);
  });

  it('falls back to everybody who may approve when it routes to HR', async () => {
    const audience = harnessFor([ADMIN, HR, EMPLOYEE], [], { to: 'HR' });

    await expect(audience.leaveApprovers('employee')).resolves.toEqual(['admin', 'hr']);
  });

  it('does not tell the requester about their own request', async () => {
    const audience = harnessFor([ADMIN, HR], [], { to: 'HR' });

    await expect(audience.leaveApprovers('hr')).resolves.toEqual(['admin']);
  });

  it('tells the line manager as well as HR, though only HR is asked to act', async () => {
    /*
     * The whole point of the wider list: a manager who never heard that somebody reporting
     * to them had asked for a week away cannot plan around it, and it is their handover
     * question to answer once it is granted.
     */
    const audience = harnessFor([ADMIN, HR, EMPLOYEE], [], { to: 'HR' }, 'manager-1');

    await expect(audience.leaveOverseers('report-1')).resolves.toEqual([
      'admin',
      'hr',
      'manager-1',
    ]);
  });
});

describe('the audience an announcement declares', () => {
  it('is everybody for an organisation-wide one', async () => {
    const audience = harnessFor([ADMIN, HR, EMPLOYEE]);

    await expect(audience.forScope(AudienceScope.ALL, null)).resolves.toEqual([
      'admin',
      'hr',
      'employee',
    ]);
  });

  it('is one department when the announcement names one', async () => {
    // Reused rather than re-derived, so a departmental announcement notifies exactly the
    // people who can open it.
    const engineering = person('eng-1', Role.EMPLOYEE, { departmentId: 'dept-eng' });
    const design = person('design-1', Role.EMPLOYEE, { departmentId: 'dept-design' });
    const audience = harnessFor([engineering, design]);

    await expect(audience.forScope(AudienceScope.DEPARTMENT, 'dept-eng')).resolves.toEqual([
      'eng-1',
    ]);
  });

  it('widens to everybody rather than nobody when a departmental scope names no department', async () => {
    // A scope with a null department is a broken row, and reaching nobody would be a silent
    // announcement; reaching everybody is at worst noisy and is visibly wrong.
    const audience = harnessFor([ADMIN, HR]);

    await expect(audience.forScope(AudienceScope.DEPARTMENT, null)).resolves.toEqual([
      'admin',
      'hr',
    ]);
  });
});
