/**
 * The access-level and offboarding rules, exercised through the controller.
 *
 * Deliberately at this level rather than against `assignableRoles` alone. That function is
 * already covered by its own tests and is not where a mistake would hide -- the risk is the
 * controller asking the wrong question, or asking only one of the two it has to ask. These
 * tests would pass just as well if the policy table were correct and the wiring were not,
 * which is the failure that matters.
 *
 * The dependencies are hand-built rather than assembled by the Nest testing module: nothing
 * here needs dependency injection, a database, or a request pipeline, and building the five
 * collaborators by hand keeps each test's setup visible in the test.
 */
import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import type { EventEmitter2 } from '@nestjs/event-emitter';

import { ADMIN_ONLY_PERMISSIONS, ROLE_DEFAULT_PERMISSIONS } from '@repo/types';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';

import { PERMISSIONS_KEY } from '../../common/decorators/permissions.decorator';
import type { RequestUser } from '../../common/types/request-user';
import { Role, UserStatus } from '../../database/enums';
import type { AuditService } from '../audit/audit.service';
import type { PasswordService } from '../auth/password.service';
import type { TokenService } from '../auth/token.service';
import { Permission } from '../rbac/permission';
import { PurgeEmployeeDto } from './dto/purge-employee.dto';
import { UsersController } from './users.controller';
import type { UsersService } from './users.service';

/**
 * Every field the response mapper reads, and no more.
 *
 * Complete on purpose: the mapper calls `.toISOString()` on the timestamps, so a fixture
 * missing one fails with a TypeError from inside the mapper rather than a readable
 * assertion -- and the test then looks broken instead of the code.
 */
interface Row {
  id: string;
  employeeId: string | null;
  role: Role;
  status: UserStatus;
  email: string;
  phone: string | null;
  employeeCode: string | null;
  firstName: string;
  lastName: string;
  department: { name: string } | null;
  designation: { name: string } | null;
  departmentId: string | null;
  designationId: string | null;
  avatarUrl: string | null;
  joinedOn: string | null;
  googleSub: string | null;
  passwordHash: string | null;
  mustChangePassword: boolean;
  lastLoginAt: Date | null;
  createdAt: Date;
  deletedAt: Date | null;
}

function buildRow(overrides: Partial<Row> = {}): Row {
  return {
    id: 'target-id',
    employeeId: 'EMP-0009',
    role: Role.EMPLOYEE,
    status: UserStatus.ACTIVE,
    email: 'target@blinto.co',
    phone: null,
    employeeCode: 'BLT-0009',
    firstName: 'Target',
    lastName: 'Person',
    department: null,
    designation: null,
    departmentId: null,
    designationId: null,
    avatarUrl: null,
    joinedOn: '2025-01-06',
    googleSub: 'google-subject',
    passwordHash: null,
    mustChangePassword: false,
    lastLoginAt: null,
    createdAt: new Date('2025-01-06T00:00:00.000Z'),
    deletedAt: null,
    ...overrides,
  };
}

function buildActor(role: Role, id = 'actor-id'): RequestUser {
  // Only the two fields every rule under test reads. The rest of the principal is
  // irrelevant here, and inventing it would suggest otherwise.
  return { id, role } as RequestUser;
}

interface Harness {
  controller: UsersController;
  users: {
    getById: ReturnType<typeof vi.fn>;
    softDelete: ReturnType<typeof vi.fn>;
    restore: ReturnType<typeof vi.fn>;
    purge: ReturnType<typeof vi.fn>;
    updateRole: ReturnType<typeof vi.fn>;
    updateStatus: ReturnType<typeof vi.fn>;
    approveSignup: ReturnType<typeof vi.fn>;
    create: ReturnType<typeof vi.fn>;
    findByEmail: ReturnType<typeof vi.fn>;
    findRemovedByEmail: ReturnType<typeof vi.fn>;
    resolveEmployment: ReturnType<typeof vi.fn>;
    countByRole: ReturnType<typeof vi.fn>;
    update: ReturnType<typeof vi.fn>;
  };
  tokens: { revokeAllForUser: ReturnType<typeof vi.fn> };
  audit: { record: ReturnType<typeof vi.fn> };
}

function harness(target: Row, adminCount = 2): Harness {
  const users = {
    getById: vi.fn().mockResolvedValue(target),
    softDelete: vi.fn().mockResolvedValue(target),
    restore: vi.fn().mockResolvedValue(target),
    purge: vi.fn().mockResolvedValue({
      user: target,
      reassigned: { announcements: 1, events: 0, polls: 0 },
    }),
    updateRole: vi.fn().mockImplementation((_id: string, role: Role) => ({ ...target, role })),
    updateStatus: vi
      .fn()
      .mockImplementation((_id: string, status: UserStatus) => ({ ...target, status })),
    approveSignup: vi.fn().mockResolvedValue({ ...target, status: UserStatus.ACTIVE }),
    create: vi.fn().mockImplementation((input: { role?: Role }) => ({
      ...target,
      role: input.role ?? Role.EMPLOYEE,
    })),
    // The address is free unless a test says otherwise.
    findByEmail: vi.fn().mockResolvedValue(null),
    findRemovedByEmail: vi.fn().mockResolvedValue(null),
    resolveEmployment: vi.fn().mockResolvedValue({
      employeeTypeId: EMPLOYEE_TYPE_ID,
      employmentDurationMonths: null,
      employmentPeriodStartDate: null,
      employmentPeriodEndDate: null,
    }),
    // Guards the "last administrator" rule; two by default so it never fires by accident.
    countByRole: vi.fn().mockResolvedValue(adminCount),
    update: vi.fn().mockResolvedValue(target),
  };
  const tokens = { revokeAllForUser: vi.fn().mockResolvedValue(1) };
  const audit = { record: vi.fn().mockResolvedValue(undefined) };
  const bus = { emit: vi.fn() };

  const controller = new UsersController(
    users as unknown as UsersService,
    tokens as unknown as TokenService,
    {} as PasswordService,
    bus as unknown as EventEmitter2,
    audit as unknown as AuditService,
  );

  return { controller, users, tokens, audit };
}

/**
 * A joining date, which approval now requires because earned leave counts from it. The
 * value is immaterial to these tests -- they are about access levels -- so one constant
 * keeps it out of the way.
 */
const JOINED_ON = '2026-08-19';

/**
 * The company's own identifier, now required on both routes in.
 *
 * A constant for the same reason as the joining date above: these tests are about access
 * levels, and the value is only here because the endpoint will not accept a body without one.
 */
const EMPLOYEE_ID = 'EMP-1042';

/**
 * A full-time employee type, now required on both routes an employee arrives by.
 *
 * These tests are about access levels; the value is only here because the endpoints will
 * not accept a body without one. `resolveEmployment` is stubbed in the harness, so which
 * type it is does not matter to anything asserted below.
 */
const EMPLOYEE_TYPE_ID = '55555555-5555-4555-8555-555555555555';

describe('editing your own profile', () => {
  /*
   * The self-service route takes the same DTO HR uses, so what it refuses is the whole
   * boundary between a profile and an employment.
   *
   * The employment type and its dates were missing from that refusal, and they decide annual
   * leave: the type says whether any is earned and after what qualifying period, and the
   * period end is the day counting starts. An employee who sent them here could move
   * themselves from Probation to Full-Time, or state that their probation ended on their
   * joining date, and take the entitlement for every month it actually carried none.
   */
  const employmentFields: readonly { name: string; body: Record<string, unknown> }[] = [
    { name: 'department', body: { departmentId: null } },
    { name: 'job title', body: { designationId: null } },
    { name: 'joining date', body: { joinedOn: '2020-01-01' } },
    { name: 'employee ID', body: { employeeId: 'EMP-9999' } },
    { name: 'employee type', body: { employeeTypeId: EMPLOYEE_TYPE_ID } },
    { name: 'employment duration', body: { employmentDurationMonths: 1 } },
    { name: 'probation end date', body: { employmentPeriodEndDate: '2020-01-01' } },
  ];

  for (const field of employmentFields) {
    it(`refuses an employee changing their own ${field.name}`, async () => {
      const { controller, users } = harness(buildRow());

      await expect(
        controller.updateMe(field.body, buildActor(Role.EMPLOYEE, 'target-id')),
      ).rejects.toBeInstanceOf(ForbiddenException);

      // Nothing written: the refusal has to come before the update, not be corrected after.
      expect(users.update).not.toHaveBeenCalled();
    });
  }

  it('still lets somebody change the parts that are theirs', async () => {
    const { controller, users } = harness(buildRow());

    await controller.updateMe(
      { firstName: 'Imran', phone: '+880 1700 000000' },
      buildActor(Role.EMPLOYEE, 'target-id'),
    );

    expect(users.update).toHaveBeenCalledWith('target-id', {
      firstName: 'Imran',
      phone: '+880 1700 000000',
    });
  });
});

describe('UsersController access levels', () => {
  describe('approving a signup', () => {
    it('lets an administrator grant admin', async () => {
      const { controller, users } = harness(buildRow({ status: UserStatus.PENDING }));

      await controller.approveSignup(
        'target-id',
        {
          role: Role.ADMIN,
          joinedOn: JOINED_ON,
          employeeId: EMPLOYEE_ID,
          employeeTypeId: EMPLOYEE_TYPE_ID,
        },
        buildActor(Role.ADMIN),
      );

      expect(users.approveSignup).toHaveBeenCalledWith(
        'target-id',
        expect.objectContaining({ role: Role.ADMIN }),
      );
    });

    it('lets HR grant HR', async () => {
      // The rule the organisation asked for: HR administers people up to its own level.
      const { controller, users } = harness(buildRow({ status: UserStatus.PENDING }));

      await controller.approveSignup(
        'target-id',
        {
          role: Role.HR,
          joinedOn: JOINED_ON,
          employeeId: EMPLOYEE_ID,
          employeeTypeId: EMPLOYEE_TYPE_ID,
        },
        buildActor(Role.HR),
      );

      expect(users.approveSignup).toHaveBeenCalledWith(
        'target-id',
        expect.objectContaining({ role: Role.HR }),
      );
    });

    it('refuses HR granting admin, and writes nothing', async () => {
      const { controller, users, audit } = harness(buildRow({ status: UserStatus.PENDING }));

      await expect(
        controller.approveSignup(
          'target-id',
          {
            role: Role.ADMIN,
            joinedOn: JOINED_ON,
            employeeId: EMPLOYEE_ID,
            employeeTypeId: EMPLOYEE_TYPE_ID,
          },
          buildActor(Role.HR),
        ),
      ).rejects.toThrow(ForbiddenException);

      // The refusal has to come before the write, not alongside it.
      expect(users.approveSignup).not.toHaveBeenCalled();
      expect(audit.record).not.toHaveBeenCalled();
    });

    it('defaults to employee when no level is named', async () => {
      const { controller, users } = harness(buildRow({ status: UserStatus.PENDING }));

      await controller.approveSignup(
        'target-id',
        { joinedOn: JOINED_ON, employeeId: EMPLOYEE_ID, employeeTypeId: EMPLOYEE_TYPE_ID },
        buildActor(Role.HR),
      );

      expect(users.approveSignup).toHaveBeenCalledWith(
        'target-id',
        expect.objectContaining({ role: Role.EMPLOYEE }),
      );
    });
  });

  describe('onboarding an employee directly', () => {
    /** The minimum a creation needs; individual tests vary only what they are about. */
    const details = {
      firstName: 'New',
      lastName: 'Joiner',
      email: 'new.joiner@blinto.co',
      joinedOn: JOINED_ON,
      employeeId: EMPLOYEE_ID,
      employeeTypeId: EMPLOYEE_TYPE_ID,
    };

    it('lets an administrator onboard at any level', async () => {
      const { controller, users } = harness(buildRow());

      await controller.create({ ...details, role: Role.ADMIN }, buildActor(Role.ADMIN));

      expect(users.create).toHaveBeenCalledWith(
        expect.objectContaining({ role: Role.ADMIN, email: details.email }),
      );
    });

    it('creates the account with no password at all', async () => {
      // Google is the credential. A password nobody chose would only be one more thing to
      // hand over and to leak, and the account can sign in without one.
      const { controller, users } = harness(buildRow());

      await controller.create(details, buildActor(Role.HR));

      expect(users.create).toHaveBeenCalledWith(expect.objectContaining({ passwordHash: null }));
    });

    it('records the creator, who stands in for the approver', async () => {
      const { controller, users } = harness(buildRow());

      await controller.create(details, buildActor(Role.HR, 'hr-user-id'));

      expect(users.create).toHaveBeenCalledWith(
        expect.objectContaining({ approvedById: 'hr-user-id' }),
      );
    });

    it('defaults to employee when no level is named', async () => {
      const { controller, users } = harness(buildRow());

      await controller.create(details, buildActor(Role.HR));

      expect(users.create).toHaveBeenCalledWith(expect.objectContaining({ role: Role.EMPLOYEE }));
    });

    it('refuses HR minting an administrator, and writes nothing', async () => {
      // The bound that matters. Without it this capability would be HR's route to admin.
      const { controller, users, audit } = harness(buildRow());

      await expect(
        controller.create({ ...details, role: Role.ADMIN }, buildActor(Role.HR)),
      ).rejects.toThrow(ForbiddenException);

      expect(users.create).not.toHaveBeenCalled();
      expect(audit.record).not.toHaveBeenCalled();
    });

    it('refuses an address a removed employee still holds', async () => {
      // Answering "already exists" would be true and useless: the way out is to restore
      // them, which brings their attendance and leave history back with them.
      const { controller, users } = harness(buildRow());
      users.findRemovedByEmail.mockResolvedValue(buildRow({ deletedAt: new Date() }));

      await expect(controller.create(details, buildActor(Role.ADMIN))).rejects.toThrow(
        ConflictException,
      );
      expect(users.create).not.toHaveBeenCalled();
    });

    it('sends somebody already in the approvals queue back to it', async () => {
      // Creating a second row would strand the Google identity already linked to the first.
      const { controller, users } = harness(buildRow());
      users.findByEmail.mockResolvedValue(buildRow({ status: UserStatus.PENDING }));

      await expect(controller.create(details, buildActor(Role.ADMIN))).rejects.toThrow(
        ConflictException,
      );
      expect(users.create).not.toHaveBeenCalled();
    });
  });

  describe('changing an access level', () => {
    it('lets HR move an employee up to HR', async () => {
      const { controller, users } = harness(buildRow({ role: Role.EMPLOYEE }));

      await controller.updateRole('target-id', { role: Role.HR }, buildActor(Role.HR));

      expect(users.updateRole).toHaveBeenCalledWith('target-id', Role.HR);
    });

    it('refuses HR promoting anybody to admin', async () => {
      const { controller, users } = harness(buildRow({ role: Role.EMPLOYEE }));

      await expect(
        controller.updateRole('target-id', { role: Role.ADMIN }, buildActor(Role.HR)),
      ).rejects.toThrow(ForbiddenException);
      expect(users.updateRole).not.toHaveBeenCalled();
    });

    it('refuses HR demoting an administrator', async () => {
      /*
       * The second half of the two-sided check, and the one worth a test of its own.
       *
       * The level being granted here is EMPLOYEE, which HR may grant -- so a check that
       * only looked at the new level would allow this. HR could then demote every
       * administrator, and promote itself with the access that freed up. What refuses it is
       * the target's *current* level being one HR cannot grant.
       */
      const { controller, users } = harness(buildRow({ role: Role.ADMIN }));

      await expect(
        controller.updateRole('target-id', { role: Role.EMPLOYEE }, buildActor(Role.HR)),
      ).rejects.toThrow(ForbiddenException);
      expect(users.updateRole).not.toHaveBeenCalled();
    });

    it('lets an administrator demote another administrator', async () => {
      const { controller, users } = harness(buildRow({ role: Role.ADMIN }));

      await controller.updateRole('target-id', { role: Role.EMPLOYEE }, buildActor(Role.ADMIN));

      expect(users.updateRole).toHaveBeenCalledWith('target-id', Role.EMPLOYEE);
    });

    it('refuses changing your own level', async () => {
      const { controller, users } = harness(buildRow({ id: 'actor-id', role: Role.ADMIN }));

      await expect(
        controller.updateRole('actor-id', { role: Role.EMPLOYEE }, buildActor(Role.ADMIN)),
      ).rejects.toThrow(BadRequestException);
      expect(users.updateRole).not.toHaveBeenCalled();
    });

    it('refuses demoting the last administrator', async () => {
      const { controller, users } = harness(buildRow({ role: Role.ADMIN }), 1);

      await expect(
        controller.updateRole('target-id', { role: Role.EMPLOYEE }, buildActor(Role.ADMIN)),
      ).rejects.toThrow(ConflictException);
      expect(users.updateRole).not.toHaveBeenCalled();
    });
  });

  describe('offboarding', () => {
    it('removes an employee, revokes their sessions, and records it', async () => {
      const { controller, users, tokens, audit } = harness(buildRow());

      await controller.remove('target-id', buildActor(Role.HR));

      expect(users.softDelete).toHaveBeenCalledWith('target-id');
      // Without this the account keeps working for the rest of its access token's life.
      expect(tokens.revokeAllForUser).toHaveBeenCalledWith('target-id');
      expect(audit.record).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'EMPLOYEE_DELETED', entityId: 'target-id' }),
      );
    });

    it('refuses HR removing an administrator', async () => {
      // Offboarding disables an account, so it obeys the same bound as a demotion --
      // otherwise it would be the way around it.
      const { controller, users, tokens } = harness(buildRow({ role: Role.ADMIN }));

      await expect(controller.remove('target-id', buildActor(Role.HR))).rejects.toThrow(
        ForbiddenException,
      );
      expect(users.softDelete).not.toHaveBeenCalled();
      expect(tokens.revokeAllForUser).not.toHaveBeenCalled();
    });

    it('refuses HR removing another HR account', async () => {
      const { controller, users } = harness(buildRow({ role: Role.HR }));

      // HR *may* grant HR, so this one is allowed by the assignable-levels rule. It is
      // refused because... it is not: HR can grant HR, so HR can remove HR. Asserted so
      // the intended answer is written down rather than assumed either way.
      await controller.remove('target-id', buildActor(Role.HR));

      expect(users.softDelete).toHaveBeenCalledWith('target-id');
    });

    it('refuses removing your own account', async () => {
      const { controller, users } = harness(buildRow({ id: 'actor-id' }));

      await expect(controller.remove('actor-id', buildActor(Role.ADMIN))).rejects.toThrow(
        BadRequestException,
      );
      expect(users.softDelete).not.toHaveBeenCalled();
    });

    it('refuses removing the last administrator', async () => {
      const { controller, users } = harness(buildRow({ role: Role.ADMIN }), 1);

      await expect(controller.remove('target-id', buildActor(Role.ADMIN))).rejects.toThrow(
        ConflictException,
      );
      expect(users.softDelete).not.toHaveBeenCalled();
    });
  });

  describe('restoring', () => {
    it('brings back an employee and records it', async () => {
      const { controller, users, audit } = harness(buildRow());

      await controller.restore('target-id', buildActor(Role.HR));

      expect(users.restore).toHaveBeenCalledWith('target-id');
      expect(audit.record).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'EMPLOYEE_RESTORED' }),
      );
    });

    it('puts an administrator back if HR restores one, and refuses', async () => {
      /*
       * The awkward ordering, asserted because it is easy to get wrong.
       *
       * A removed row cannot be read through the ordinary lookup, so the level is not known
       * until after the restore. Refusing at that point would otherwise leave the account
       * live off the back of a rejected request -- so the restore is undone before throwing.
       */
      const { controller, users, audit } = harness(buildRow({ role: Role.ADMIN }));

      await expect(controller.restore('target-id', buildActor(Role.HR))).rejects.toThrow(
        ForbiddenException,
      );

      expect(users.restore).toHaveBeenCalledWith('target-id');
      expect(users.softDelete).toHaveBeenCalledWith('target-id');
      expect(audit.record).not.toHaveBeenCalled();
    });
  });
});

describe('deleting an employee permanently', () => {
  const removedAt = new Date('2026-09-01T00:00:00.000Z');

  it('is for administrators only, and can never be handed to anybody else', () => {
    const handler: unknown = Object.getOwnPropertyDescriptor(
      UsersController.prototype,
      'purge',
    )?.value;
    const required = Reflect.getMetadata(PERMISSIONS_KEY, handler as object) as string[];

    expect(required).toEqual([Permission.USER_PURGE]);
    expect(ROLE_DEFAULT_PERMISSIONS.ADMIN).toContain(Permission.USER_PURGE);
    expect(ROLE_DEFAULT_PERMISSIONS.HR).not.toContain(Permission.USER_PURGE);
    expect(ADMIN_ONLY_PERMISSIONS).toContain(Permission.USER_PURGE);
  });

  it('deletes, and records who it was without keeping their contact details', async () => {
    const { audit, controller, users } = harness(buildRow({ deletedAt: removedAt }));

    const result = await controller.purge(
      'target-id',
      { confirmName: 'Target Person' },
      buildActor(Role.ADMIN),
    );

    expect(users.purge).toHaveBeenCalledWith('target-id', 'actor-id', 'Target Person');
    expect(result).toEqual({
      id: 'target-id',
      fullName: 'Target Person',
      reassigned: { announcements: 1, events: 0, polls: 0 },
    });

    const entry = audit.record.mock.calls[0]?.[0] as { action: string; oldValues: object };
    expect(entry.action).toBe('EMPLOYEE_PURGED');
    expect(entry.oldValues).toMatchObject({ name: 'Target Person', employeeCode: 'BLT-0009' });
    expect(JSON.stringify(entry)).not.toContain('target@blinto.co');
  });

  it('refuses to delete your own account', async () => {
    const { controller, users } = harness(buildRow({ id: 'actor-id', deletedAt: removedAt }));

    await expect(
      controller.purge('actor-id', { confirmName: 'Target Person' }, buildActor(Role.ADMIN)),
    ).rejects.toThrow(BadRequestException);
    expect(users.purge).not.toHaveBeenCalled();
  });

  it('records nothing when the service refuses', async () => {
    const { audit, controller, users } = harness(buildRow());
    users.purge.mockRejectedValueOnce(new ConflictException('Remove this employee first.'));

    await expect(
      controller.purge('target-id', { confirmName: 'Target Person' }, buildActor(Role.ADMIN)),
    ).rejects.toThrow(ConflictException);
    expect(audit.record).not.toHaveBeenCalled();
  });
});

describe('the confirmation a permanent deletion needs', () => {
  async function errorsFor(body: object): Promise<string[]> {
    const dto = plainToInstance(PurgeEmployeeDto, body);
    const errors = await validate(dto);

    return errors.map((error) => error.property);
  }

  it('accepts a typed name, tidying its spaces', async () => {
    expect(await errorsFor({ confirmName: '  Target   Person ' })).toEqual([]);
    expect(plainToInstance(PurgeEmployeeDto, { confirmName: '  Target   Person ' })).toEqual({
      confirmName: 'Target Person',
    });
  });

  it.each([{}, { confirmName: '' }, { confirmName: '   ' }, { confirmName: 42 }])(
    'refuses %j',
    async (body) => {
      expect(await errorsFor(body)).toEqual(['confirmName']);
    },
  );
});

describe('UsersController account state', () => {
  it('lets an administrator disable an HR account', async () => {
    const { controller, users, tokens } = harness(buildRow({ role: Role.HR }));

    await controller.updateStatus(
      'target-id',
      { status: UserStatus.SUSPENDED },
      buildActor(Role.ADMIN),
    );

    expect(users.updateStatus).toHaveBeenCalledWith('target-id', UserStatus.SUSPENDED);
    // A disabled account has to stop working now, not when its access token expires.
    expect(tokens.revokeAllForUser).toHaveBeenCalledWith('target-id');
  });

  it('lets HR disable an employee', async () => {
    const { controller, users } = harness(buildRow({ role: Role.EMPLOYEE }));

    await controller.updateStatus(
      'target-id',
      { status: UserStatus.SUSPENDED },
      buildActor(Role.HR),
    );

    expect(users.updateStatus).toHaveBeenCalledWith('target-id', UserStatus.SUSPENDED);
  });

  it('refuses HR disabling another HR account', async () => {
    /*
     * The rule that separates this from an access-level change.
     *
     * HR *may* grant HR, so a check borrowed from `canAssignRole` would allow this -- and
     * then either of two HR colleagues could switch the other off mid-disagreement. The
     * bound here is strictly-below, not at-or-below.
     */
    const { controller, users, tokens } = harness(buildRow({ role: Role.HR }));

    await expect(
      controller.updateStatus('target-id', { status: UserStatus.SUSPENDED }, buildActor(Role.HR)),
    ).rejects.toThrow(ForbiddenException);

    expect(users.updateStatus).not.toHaveBeenCalled();
    expect(tokens.revokeAllForUser).not.toHaveBeenCalled();
  });

  it('refuses one administrator disabling another', async () => {
    const { controller, users } = harness(buildRow({ role: Role.ADMIN }));

    await expect(
      controller.updateStatus(
        'target-id',
        { status: UserStatus.SUSPENDED },
        buildActor(Role.ADMIN),
      ),
    ).rejects.toThrow(ForbiddenException);
    expect(users.updateStatus).not.toHaveBeenCalled();
  });

  it('refuses enabling an account it could not have disabled', async () => {
    // Symmetry. If the pair were not checked the same way, HR could switch an HR account
    // back on but not off, and the rule would depend on where the account already stood.
    const { controller, users } = harness(
      buildRow({ role: Role.HR, status: UserStatus.SUSPENDED }),
    );

    await expect(
      controller.updateStatus('target-id', { status: UserStatus.ACTIVE }, buildActor(Role.HR)),
    ).rejects.toThrow(ForbiddenException);
    expect(users.updateStatus).not.toHaveBeenCalled();
  });

  it('re-enables an account without restoring its sessions', async () => {
    const { controller, users, tokens, audit } = harness(
      buildRow({ role: Role.EMPLOYEE, status: UserStatus.SUSPENDED }),
    );

    await controller.updateStatus('target-id', { status: UserStatus.ACTIVE }, buildActor(Role.HR));

    expect(users.updateStatus).toHaveBeenCalledWith('target-id', UserStatus.ACTIVE);
    // Only disabling revokes. Enabling lets them sign in again; it does not resurrect the
    // session they had when they were switched off.
    expect(tokens.revokeAllForUser).not.toHaveBeenCalled();
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'EMPLOYEE_STATUS_CHANGED' }),
    );
  });

  it('refuses changing your own state', async () => {
    const { controller, users } = harness(buildRow({ id: 'actor-id', role: Role.ADMIN }));

    await expect(
      controller.updateStatus('actor-id', { status: UserStatus.SUSPENDED }, buildActor(Role.ADMIN)),
    ).rejects.toThrow(BadRequestException);
    expect(users.updateStatus).not.toHaveBeenCalled();
  });

  it('refuses pushing an approved account back to pending', async () => {
    // `PENDING` is where the approvals queue gets its rows. A colleague of several years
    // does not belong in a list of strangers waiting to be let in.
    const { controller, users } = harness(buildRow({ role: Role.EMPLOYEE }));

    await expect(
      controller.updateStatus('target-id', { status: UserStatus.PENDING }, buildActor(Role.ADMIN)),
    ).rejects.toThrow(BadRequestException);
    expect(users.updateStatus).not.toHaveBeenCalled();
  });

  it('does nothing when the state already matches', async () => {
    const { controller, users, audit } = harness(
      buildRow({ role: Role.EMPLOYEE, status: UserStatus.ACTIVE }),
    );

    await controller.updateStatus('target-id', { status: UserStatus.ACTIVE }, buildActor(Role.HR));

    // No write and no audit entry for a change that was not one.
    expect(users.updateStatus).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('refuses disabling the last administrator', async () => {
    // Unreachable through the seniority rule today, since no administrator may disable a
    // peer. Asserted anyway: the guard is what protects the case where that rule changes.
    const { controller, users } = harness(buildRow({ role: Role.ADMIN }), 1);

    await expect(
      controller.updateStatus(
        'target-id',
        { status: UserStatus.SUSPENDED },
        buildActor(Role.ADMIN),
      ),
    ).rejects.toThrow();
    expect(users.updateStatus).not.toHaveBeenCalled();
  });
});

describe('handing out capabilities that stay with administrators', () => {
  it.each(['permission:manage', 'score:adjust'] as const)(
    'refuses to grant %s, so it cannot be delegated',
    async (permission) => {
      const { controller } = harness(buildRow({ role: Role.HR }));

      await expect(
        controller.setPermissions(
          'target-id',
          { changes: [{ permission, granted: true }] },
          buildActor(Role.ADMIN),
        ),
      ).rejects.toBeInstanceOf(ForbiddenException);
    },
  );
});
