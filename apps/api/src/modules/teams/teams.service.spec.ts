import type { FindOperator } from 'typeorm';

import { UserStatus } from '../../database/enums';
import { TeamsService } from './teams.service';

interface TeamRow {
  id: string;
  name: string;
  description: string | null;
  plannedSize: number | null;
  leadUserId: string | null;
  isActive: boolean;
  lead?: UserRow | null;
  members?: UserRow[];
}

interface UserRow {
  id: string;
  firstName: string;
  lastName: string;
  teamId: string | null;
  status: UserStatus;
  employeeId: string | null;
  employeeCode: string | null;
  avatarUrl: string | null;
  department: null;
  designation: null;
}

/**
 * Matches a TypeORM `where` against a row, understanding `Not`, `In`, and `IsNull`.
 *
 * Takes `object` and widens once inside, rather than asking callers for an index signature.
 * Putting one on the row types would let a fixture invent a field the entity does not have,
 * and the point of typing the fixtures at all is that it cannot.
 */
function matches(where: Record<string, unknown>, candidate: object): boolean {
  const row = candidate as Record<string, unknown>;

  return Object.entries(where).every(([key, expected]) => {
    if (expected && typeof expected === 'object' && 'type' in expected) {
      const operator = expected as FindOperator<unknown>;
      const value = operator.value;

      if (operator.type === 'not') {
        return row[key] !== value;
      }

      if (operator.type === 'in') {
        return Array.isArray(value) && value.includes(row[key]);
      }

      if (operator.type === 'isNull') {
        return row[key] === null || row[key] === undefined;
      }
    }

    return expected === row[key];
  });
}

interface Harness {
  service: TeamsService;
  teams: TeamRow[];
  users: UserRow[];
  audited: string[];
}

function person(id: string, firstName: string, overrides: Partial<UserRow> = {}): UserRow {
  return {
    id,
    firstName,
    lastName: 'Rahman',
    teamId: null,
    status: UserStatus.ACTIVE,
    employeeId: null,
    employeeCode: null,
    avatarUrl: null,
    department: null,
    designation: null,
    ...overrides,
  };
}

function harnessFor(users: UserRow[], teams: TeamRow[] = []): Harness {
  const audited: string[] = [];
  let nextId = 0;

  /** Hydrates the relations `load` asks for, which the real repository does by joining. */
  const hydrate = (team: TeamRow): TeamRow => ({
    ...team,
    lead: users.find((user) => user.id === team.leadUserId) ?? null,
    members: users.filter((user) => user.teamId === team.id),
  });

  const teamRepo = {
    create: (values: Partial<TeamRow>) => ({ ...values }) as TeamRow,
    save: (values: TeamRow) => {
      const row = { ...values, id: `team-${String(++nextId)}`, leadUserId: null };
      teams.push(row);

      return Promise.resolve(row);
    },
    find: ({ where }: { where?: Record<string, unknown> }) =>
      Promise.resolve(teams.filter((row) => matches(where ?? {}, row)).map(hydrate)),
    findOne: ({ where }: { where: Record<string, unknown> }) =>
      Promise.resolve(teams.filter((row) => matches(where, row)).map(hydrate)[0] ?? null),
    update: (where: Record<string, unknown>, patch: Partial<TeamRow>) => {
      for (const row of teams.filter((candidate) => matches(where, candidate))) {
        Object.assign(row, patch);
      }

      return Promise.resolve({});
    },
  };

  const userRepo = {
    find: ({ where }: { where: Record<string, unknown> }) =>
      Promise.resolve(users.filter((row) => matches(where, row))),
    findOne: ({ where }: { where: Record<string, unknown> }) =>
      Promise.resolve(users.find((row) => matches(where, row)) ?? null),
    count: ({ where }: { where: Record<string, unknown> }) =>
      Promise.resolve(users.filter((row) => matches(where, row)).length),
    update: (where: Record<string, unknown>, patch: Partial<UserRow>) => {
      for (const row of users.filter((candidate) => matches(where, candidate))) {
        Object.assign(row, patch);
      }

      return Promise.resolve({});
    },
  };

  const service = new TeamsService(
    teamRepo as never,
    userRepo as never,
    {
      record: (entry: { action: string }) => {
        audited.push(entry.action);

        return Promise.resolve();
      },
    } as never,
    {
      /*
       * The transaction hands back the same fakes, dispatched by entity name.
       *
       * Both repositories are reachable inside it, which matters: moving somebody out of a
       * team and clearing the appointment that depended on them happen in one transaction,
       * and a fake that could only see users would let the second half go unchecked.
       */
      transaction: (run: (manager: unknown) => Promise<unknown>) =>
        run({
          getRepository: (target: { name?: string }) =>
            target.name === 'TeamEntity' ? teamRepo : userRepo,
        }),
    } as never,
  );

  return { service, teams, users, audited };
}

const ENGINEERING: TeamRow = {
  id: 'team-eng',
  name: 'Engineering',
  description: null,
  plannedSize: 8,
  leadUserId: null,
  isActive: true,
};

describe('building a team', () => {
  it('moves people in, and out of whatever team they were in', async () => {
    // Membership is exclusive, so adding somebody is also removing them from elsewhere. The
    // alternative -- refusing the move -- would make an administrator empty the other team
    // first to achieve exactly the same thing.
    const users = [
      person('u1', 'Rafsan', { teamId: 'team-old' }),
      person('u2', 'Fatema'),
      person('u3', 'Abu', { teamId: 'team-eng' }),
    ];
    const { service } = harnessFor(users, [{ ...ENGINEERING }]);

    await service.setMembers('team-eng', ['u1', 'u2'], 'admin');

    expect(users[0]?.teamId).toBe('team-eng');
    expect(users[1]?.teamId).toBe('team-eng');
    // Left out of the new list, so no longer in the team.
    expect(users[2]?.teamId).toBeNull();
  });

  it('refuses a lead who is not one of the team’s own members', async () => {
    const users = [person('u1', 'Rafsan', { teamId: 'team-eng' }), person('u2', 'Fatema')];
    const { service } = harnessFor(users, [{ ...ENGINEERING }]);

    await expect(service.setLead('team-eng', 'u2', 'admin')).rejects.toThrow(
      /one of the team’s own members/,
    );
  });

  it('refuses to make one person the lead of two teams', async () => {
    // Enforced here and by a unique index, because two administrators appointing at once
    // would both pass this read.
    const users = [person('u1', 'Rafsan', { teamId: 'team-eng' })];
    const { service } = harnessFor(users, [
      { ...ENGINEERING },
      {
        id: 'team-ops',
        name: 'Operations',
        description: null,
        plannedSize: null,
        leadUserId: 'u1',
        isActive: true,
      },
    ]);

    await expect(service.setLead('team-eng', 'u1', 'admin')).rejects.toThrow(/already lead/);
  });

  it('stops somebody leading a team they have just been removed from', async () => {
    /*
     * Otherwise the team's approver is somebody who no longer belongs to it, which is not a
     * hierarchy anybody described. Cleared rather than refused: removing a person from a team
     * is ordinary, and appointing their replacement is the next act rather than a
     * precondition of this one.
     */
    const users = [person('u1', 'Rafsan', { teamId: 'team-eng' }), person('u2', 'Fatema')];
    const teams = [{ ...ENGINEERING, leadUserId: 'u1' }];
    const { service } = harnessFor(users, teams);

    await service.setMembers('team-eng', ['u2'], 'admin');

    expect(teams[0]?.leadUserId).toBeNull();
  });

  it('does not enforce the planned size, which is a figure and not a cap', async () => {
    // Refusing the eighth member of a team planned at seven would only teach whoever set the
    // figure to set it higher.
    const users = [person('u1', 'Rafsan'), person('u2', 'Fatema'), person('u3', 'Abu')];
    const { service } = harnessFor(users, [{ ...ENGINEERING, plannedSize: 2 }]);

    await service.setMembers('team-eng', ['u1', 'u2', 'u3'], 'admin');

    const team = await service.findOne('team-eng');

    expect(team.memberCount).toBe(3);
    expect(team.plannedSize).toBe(2);
  });
});

describe('routing from the chart', () => {
  it('sends a member to their lead and the lead to HR', async () => {
    const users = [
      person('lead', 'Rafsan', { teamId: 'team-eng' }),
      person('member', 'Fatema', { teamId: 'team-eng' }),
      person('outsider', 'Abu'),
    ];
    const { service } = harnessFor(users, [{ ...ENGINEERING, leadUserId: 'lead' }]);

    await expect(service.routeFor('member')).resolves.toEqual({
      to: 'LEAD',
      leadUserId: 'lead',
      teamId: 'team-eng',
    });
    await expect(service.routeFor('lead')).resolves.toEqual({ to: 'HR', reason: 'IS_LEAD' });
    await expect(service.routeFor('outsider')).resolves.toEqual({ to: 'HR', reason: 'NO_TEAM' });
  });

  it('gives a lead their own members and not themselves', async () => {
    const users = [
      person('lead', 'Rafsan', { teamId: 'team-eng' }),
      person('member', 'Fatema', { teamId: 'team-eng' }),
      person('other', 'Abu', { teamId: 'team-ops' }),
    ];
    const { service } = harnessFor(users, [{ ...ENGINEERING, leadUserId: 'lead' }]);

    await expect(service.memberIdsLedBy('lead')).resolves.toEqual(['member']);
    // Somebody who leads nothing has an empty queue rather than everybody's.
    await expect(service.memberIdsLedBy('member')).resolves.toEqual([]);
  });

  it('returns a switched-off team’s members to HR', async () => {
    const users = [
      person('lead', 'Rafsan', { teamId: 'team-eng' }),
      person('member', 'Fatema', { teamId: 'team-eng' }),
    ];
    const { service } = harnessFor(users, [
      { ...ENGINEERING, leadUserId: 'lead', isActive: false },
    ]);

    await expect(service.routeFor('member')).resolves.toEqual({
      to: 'HR',
      reason: 'INACTIVE_TEAM',
    });
    await expect(service.memberIdsLedBy('lead')).resolves.toEqual([]);
  });
});
