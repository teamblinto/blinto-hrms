import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Permission, type PermissionChange, type PermissionOverride } from '@repo/types';

import { resolveEmploymentDates } from './employment';
import { type LeaveRoute, routeLeaveApproval } from './leave-approver';
import {
  DataSource,
  ILike,
  IsNull,
  LessThanOrEqual,
  MoreThan,
  Not,
  Or,
  Repository,
  type EntityManager,
  type FindOptionsWhere,
} from 'typeorm';

import {
  databaseErrorCode,
  databaseErrorConstraint,
  PostgresErrorCode,
} from '../../database/database-error';
import { nextEmployeeCode } from '../../database/employee-code';
import {
  AnnouncementEntity,
  AttendancePolicyEntity,
  AttendancePolicyVersionEntity,
  AttendanceSessionEntity,
  CompanyEventEntity,
  EmployeeTypeEntity,
  HolidayEntity,
  LeaveBalanceTransactionEntity,
  PollEntity,
  ReminderDeliveryEntity,
  TelegramLinkTokenEntity,
  UserEntity,
  UserPermissionOverrideEntity,
  type User,
} from '../../database/entities';
import { Role, UserStatus } from '../../database/enums';
import { ALL_PERMISSIONS } from '../rbac/permission';
import { effectivePermissionsFor } from '../rbac/role-permissions';
import { AuthErrorCode } from '../auth/auth.constants';

export interface CreateUserInput {
  email: string;
  employeeTypeId?: string | null;
  employmentDurationMonths?: number | null;
  employmentPeriodStartDate?: string | null;
  employmentPeriodEndDate?: string | null;
  /** The company's own identifier. Null only for the seeded administrator. */
  employeeId?: string | null;
  /**
   * Null for an employee onboarded from the HR portal, who signs in with Google and has no
   * password to be given. The seeded administrator is the only account created with one,
   * because there is nobody to admit the first administrator and no Google link yet.
   */
  passwordHash?: string | null;
  firstName: string;
  lastName: string;
  role?: Role;
  phone?: string | null;
  departmentId?: string | null;
  designationId?: string | null;
  joinedOn?: string | null;
  mustChangePassword?: boolean;
  /** Who created the account. Recorded in the same columns an approval uses. */
  approvedById?: string | null;
}

/** A verified Google identity, as it arrives from a signup. */
export interface GoogleSignupInput {
  googleSub: string;
  email: string;
  firstName: string;
  lastName: string;
  avatarUrl: string | null;
}

/** What an approver decides. Everything here is unset while the signup is pending. */
export interface ApproveSignupInput {
  /** The company's own identifier, entered by the approver. */
  employeeId: string;
  employeeTypeId: string;
  employmentDurationMonths?: number | null;
  /** The day a qualifying period ended, when the person admitted served one already. */
  employmentPeriodEndDate?: string | null;
  role: Role;
  departmentId: string | null;
  designationId: string | null;
  /** Required: earned leave counts office working days from this date. */
  joinedOn: string;
  approvedById: string;
}

/** What the caller says about somebody's employment; the period dates are derived. */
export interface EmploymentInput {
  employeeTypeId: string;
  joinedOn: string | null;
  employmentDurationMonths?: number | null;
  /**
   * The period end this employee already had, when one is being replaced.
   *
   * Carries the intern-to-permanent case. A type that needs no duration of its own inherits
   * the end of the period that just finished, so annual leave starts when the internship
   * did, not when the person first walked in.
   */
  previousPeriodEndDate?: string | null;
  /**
   * A period end HR states outright, for employment that ended before this system existed.
   *
   * Absent means nothing was said and whatever is stored stands; null means there was no
   * qualifying period, so eligibility is the joining date; a date is used as it is. Only
   * meaningful for a type that derives no period of its own -- see `resolveEmploymentDates`.
   */
  periodEndDate?: string | null;
}

/** The derived fields, ready to write. */
export interface ResolvedEmployment {
  employeeTypeId: string;
  employmentDurationMonths: number | null;
  employmentPeriodStartDate: string | null;
  employmentPeriodEndDate: string | null;
  annualLeaveEligibleFrom: string | null;
}

export interface UpdateUserInput {
  employeeTypeId?: string;
  employmentDurationMonths?: number | null;
  /**
   * The day a probation or internship ended, for staff who served one before this system
   * was installed. Null clears it, which puts eligibility back on the joining date.
   */
  employmentPeriodEndDate?: string | null;
  /** HR may correct it, and must be able to: existing accounts have none. */
  employeeId?: string;
  firstName?: string;
  lastName?: string;
  phone?: string | null;
  avatarUrl?: string | null;
  departmentId?: string | null;
  designationId?: string | null;
  joinedOn?: string | null;
}

export interface ListUsersOptions {
  page: number;
  pageSize: number;
  role?: Role | undefined;
  status?: UserStatus | undefined;
  departmentId?: string | undefined;
  designationId?: string | undefined;
  search?: string | undefined;
  /**
   * List offboarded employees instead of current ones.
   *
   * Deliberately either/or rather than an "include" flag. Mixing removed people into the
   * directory would mean every screen that renders a row has to remember to say so, and
   * the one screen that forgets shows a former employee as though they still worked here.
   */
  deleted?: boolean | undefined;
}

/** Relations every profile response needs; loaded once rather than lazily per row. */
const PROFILE_RELATIONS = { department: true, designation: true } as const;

/**
 * Owns every read and write against the `users` table.
 *
 * Auth-specific bookkeeping (failure counters, lockout timestamps) lives here because
 * the data does, while the policy that decides *when* to lock an account stays in
 * `AuthService`.
 */
@Injectable()
export class UsersService {
  constructor(
    @InjectRepository(UserEntity)
    private readonly users: Repository<UserEntity>,
    @InjectRepository(EmployeeTypeEntity)
    private readonly employeeTypes: Repository<EmployeeTypeEntity>,
    @InjectRepository(UserPermissionOverrideEntity)
    private readonly overrides: Repository<UserPermissionOverrideEntity>,
    private readonly dataSource: DataSource,
  ) {}

  /**
   * Creates an active account outright, with an employee code and no approval step.
   *
   * Two callers. The seed uses it for the first administrator, who cannot be admitted by
   * anybody because nobody exists yet. HR uses it to onboard somebody directly, entering the
   * person before they have ever signed in -- their Google identity attaches itself on first
   * sign-in, matched on the address.
   *
   * The account is `ACTIVE` immediately, by the entity's own default. That is the point of
   * the path: an account HR created needs no second decision, so there is nothing to approve
   * and nobody waiting in a queue.
   */
  async create(input: CreateUserInput): Promise<User> {
    try {
      return await this.dataSource.transaction(async (manager) => {
        const repository = manager.getRepository(UserEntity);
        const user = repository.create({
          employeeCode: await nextEmployeeCode(manager),
          email: input.email,
          employeeId: input.employeeId ?? null,
          employeeTypeId: input.employeeTypeId ?? null,
          employmentDurationMonths: input.employmentDurationMonths ?? null,
          employmentPeriodStartDate: input.employmentPeriodStartDate ?? null,
          employmentPeriodEndDate: input.employmentPeriodEndDate ?? null,
          passwordHash: input.passwordHash ?? null,
          firstName: input.firstName,
          lastName: input.lastName,
          phone: input.phone ?? null,
          departmentId: input.departmentId ?? null,
          designationId: input.designationId ?? null,
          joinedOn: input.joinedOn ?? null,
          role: input.role ?? Role.EMPLOYEE,
          mustChangePassword: input.mustChangePassword ?? false,
          // Whoever created the account stands in for the approver: they made the same
          // decision, just without a queue.
          approvedById: input.approvedById ?? null,
          approvedAt: input.approvedById ? new Date() : null,
        });

        const saved = await repository.save(user);

        return repository.findOneOrFail({
          where: { id: saved.id },
          relations: PROFILE_RELATIONS,
        });
      });
    } catch (error) {
      // Two unique columns can fail here now -- the email address and the company's employee
      // identifier -- and the caller has to be told which, because they change different
      // fields to fix it. The generated employee code cannot be the culprit: it comes from a
      // sequence that never repeats.
      if (databaseErrorCode(error) === PostgresErrorCode.UNIQUE_VIOLATION) {
        throw duplicateIdentifier(error);
      }

      throw error;
    }
  }

  /**
   * Turns a chosen employee type and a duration into the fields actually stored.
   *
   * The end date is never accepted from a caller: it is worked out here from the joining
   * date and the duration, so the two can never disagree on screen. A type that demands a
   * duration and is given none is refused by name, because "duration is required" tells
   * somebody nothing about which of the five they picked.
   */
  async resolveEmployment(input: EmploymentInput): Promise<ResolvedEmployment> {
    const type = await this.employeeTypes.findOne({ where: { id: input.employeeTypeId } });

    if (!type) {
      throw new NotFoundException('That employee type does not exist.');
    }

    const months = input.employmentDurationMonths ?? null;

    if (type.requiresDuration && (months === null || months <= 0)) {
      throw new BadRequestException({
        code: 'EMPLOYMENT_DURATION_REQUIRED',
        message: `${type.name} needs a duration in months, so the period end date can be worked out.`,
      });
    }

    /*
     * A stated period end cannot precede the employment it belongs to.
     *
     * The mistake it catches is a plausible one: HR recording a probation that ended years
     * ago mistypes the year, and a date before the joining date would set annual leave
     * counting from before the person worked here -- entitlement for months that do not
     * exist. The type is not consulted, because the check is about the two dates and holds
     * whichever type derives from them.
     */
    if (
      input.periodEndDate &&
      input.joinedOn &&
      input.periodEndDate < input.joinedOn &&
      !type.requiresDuration
    ) {
      throw new BadRequestException({
        code: 'EMPLOYMENT_PERIOD_END_BEFORE_JOINING',
        message: 'A probation cannot have ended before the joining date.',
      });
    }

    /*
     * A permanent type that earns annual leave has to say when the qualifying period ended.
     *
     * That date is what annual leave counts from, and the alternative to requiring it is the
     * failure this exists to prevent: leaving it out silently falls back to the joining date,
     * which hands somebody a year of entitlement for months they spent on probation earning
     * none. It is not recoverable by looking at anything either -- the period is over and no
     * row here describes it.
     *
     * Somebody permanent from their first day is not an exception: their qualifying period
     * ended on the day they joined, and entering that date says so. The onboarding form
     * offers the joining date as the default, so the common case is one click rather than a
     * question with no answer.
     *
     * An employee already carrying a period end satisfies it without anything being sent --
     * that is the `previousPeriodEndDate` below -- so editing a department does not demand a
     * date that is already recorded.
     */
    const periodEnd =
      input.periodEndDate !== undefined ? input.periodEndDate : input.previousPeriodEndDate;

    if (!type.requiresDuration && type.annualLeaveEligible && !periodEnd) {
      throw new BadRequestException({
        code: 'EMPLOYMENT_PERIOD_END_REQUIRED',
        message: `${type.name} needs the date the probation period ended, because annual leave is counted from it. For somebody permanent from their first day, that is their joining date.`,
      });
    }

    return {
      employeeTypeId: type.id,
      ...resolveEmploymentDates({
        joinedOn: input.joinedOn,
        durationMonths: months,
        policy: type,
        previousPeriodEndDate: input.previousPeriodEndDate ?? null,
        // Passed through untouched, `undefined` included: "nothing was said" and "there was
        // no period" are different instructions and the resolver acts on each differently.
        ...(input.periodEndDate !== undefined ? { periodEndDate: input.periodEndDate } : {}),
      }),
    };
  }

  findByEmail(email: string): Promise<User | null> {
    return this.users.findOne({ where: { email }, relations: PROFILE_RELATIONS });
  }

  /**
   * An offboarded account holding this address, if there is one.
   *
   * The email index covers removed rows too, so creating an employee at an address a former
   * colleague still owns fails on a unique constraint -- a database error where the truthful
   * answer is "that person was removed; restore them". This exists to produce that answer.
   */
  findRemovedByEmail(email: string): Promise<User | null> {
    return this.users.findOne({
      where: { email, deletedAt: Not(IsNull()) },
      withDeleted: true,
    });
  }

  findByGoogleSub(googleSub: string): Promise<User | null> {
    return this.users.findOne({ where: { googleSub }, relations: PROFILE_RELATIONS });
  }

  /**
   * Finds an account by identity even if it has been offboarded.
   *
   * Needed because the two lookups above deliberately cannot see a removed row, and the
   * email and Google subject columns are still unique across every row including those.
   * So a former employee signing in again matches nothing, registration is attempted, and
   * the insert fails on a unique constraint -- a database error where the truthful answer
   * is "that account was removed; ask an administrator to restore it".
   *
   * It exists to produce that answer, not to sign anybody in.
   */
  findRemovedByIdentity(email: string, googleSub: string): Promise<User | null> {
    return this.users.findOne({
      where: [
        { email, deletedAt: Not(IsNull()) },
        { googleSub, deletedAt: Not(IsNull()) },
      ],
      withDeleted: true,
    });
  }

  /**
   * Records a Google signup as a pending row.
   *
   * No employee code and no role that means anything: the account is an identity and a
   * claim to work here, nothing more. `EMPLOYEE` sits in the role column only because it is
   * the column default -- a `PENDING` account is refused a session, so the value is never
   * read for an access decision until approval overwrites it.
   */
  async createPendingFromGoogle(input: GoogleSignupInput): Promise<User> {
    try {
      const saved = await this.users.save(
        this.users.create({
          email: input.email,
          googleSub: input.googleSub,
          firstName: input.firstName,
          lastName: input.lastName,
          avatarUrl: input.avatarUrl,
          passwordHash: null,
          employeeCode: null,
          role: Role.EMPLOYEE,
          status: UserStatus.PENDING,
          mustChangePassword: false,
        }),
      );

      return await this.getById(saved.id);
    } catch (error) {
      if (databaseErrorCode(error) === PostgresErrorCode.UNIQUE_VIOLATION) {
        throw new ConflictException({
          code: AuthErrorCode.EMAIL_ALREADY_REGISTERED,
          message: 'An account with this email already exists.',
        });
      }

      throw error;
    }
  }

  /**
   * Attaches a Google identity to an account that was created before it.
   *
   * Google asserts the address is verified, so a match proves the same person -- which is
   * what lets the seeded administrator, and anyone predating this flow, start using the
   * button without a separate linking step.
   */
  async linkGoogle(id: string, googleSub: string, avatarUrl: string | null): Promise<User> {
    await this.users.update({ id }, { googleSub, ...(avatarUrl ? { avatarUrl } : {}) });

    return this.getById(id);
  }

  /**
   * Brings the stored photo back in line with Google's, on every Google sign-in.
   *
   * Without this an avatar was captured once, at signup, and never again -- so a person whose
   * Google photo was missing that day never got one, and one whose photo changed kept the old
   * URL until it expired and silently broke. Both looked like "sometimes the Google avatar
   * does not show".
   *
   * A photo that did not come from Google is left alone: it was set deliberately, and Google
   * has no claim on it. The test is the host, which is a heuristic, but the failure mode is
   * mild in both directions -- at worst a Google photo is left stale, or a photo that merely
   * happens to be hosted there is refreshed.
   */
  async syncGoogleAvatar(user: User, googleAvatarUrl: string | null): Promise<User> {
    if (!googleAvatarUrl || user.avatarUrl === googleAvatarUrl) {
      return user;
    }

    if (user.avatarUrl && !isGoogleAvatar(user.avatarUrl)) {
      return user;
    }

    await this.users.update({ id: user.id }, { avatarUrl: googleAvatarUrl });

    return this.getById(user.id);
  }

  /** The approval queue, oldest first: whoever has waited longest is dealt with first. */
  findPending(): Promise<User[]> {
    return this.users.find({
      where: { status: UserStatus.PENDING },
      order: { createdAt: 'ASC' },
    });
  }

  /**
   * Turns a pending signup into a real account.
   *
   * The employee code is reserved here rather than at signup, in the same transaction as
   * the status change, so a number is spent only on somebody who actually joined.
   */
  async approveSignup(id: string, input: ApproveSignupInput): Promise<User> {
    return this.dataSource.transaction(async (manager) => {
      const repository = manager.getRepository(UserEntity);
      // Locked because two approvers clicking at once would otherwise both reserve a code
      // and the second would overwrite the first, leaking a number.
      const user = await repository.findOne({ where: { id }, lock: { mode: 'pessimistic_write' } });

      if (!user) {
        throw new NotFoundException('User not found.');
      }

      if (user.status !== UserStatus.PENDING) {
        throw new ConflictException({
          code: 'SIGNUP_NOT_PENDING',
          message: 'This account has already been decided on.',
        });
      }

      await repository.update(
        { id },
        {
          status: UserStatus.ACTIVE,
          role: input.role,
          departmentId: input.departmentId,
          designationId: input.designationId,
          joinedOn: input.joinedOn,
          employeeId: input.employeeId,
          ...(await this.resolveEmployment({
            employeeTypeId: input.employeeTypeId,
            joinedOn: input.joinedOn,
            employmentDurationMonths: input.employmentDurationMonths ?? null,
            periodEndDate: input.employmentPeriodEndDate ?? null,
          })),
          employeeCode: await nextEmployeeCode(manager),
          approvedById: input.approvedById,
          approvedAt: new Date(),
        },
      );

      return repository.findOneOrFail({ where: { id }, relations: PROFILE_RELATIONS });
    });
  }

  /**
   * Deletes a rejected signup outright.
   *
   * A hard delete rather than the soft delete used for offboarding, because a pending row
   * owns no history worth preserving -- and leaving it behind would block the address if
   * the same person were later meant to join.
   */
  async rejectSignup(id: string): Promise<User> {
    const user = await this.getById(id);

    if (user.status !== UserStatus.PENDING) {
      throw new ConflictException({
        code: 'SIGNUP_NOT_PENDING',
        message: 'Only a pending signup can be rejected.',
      });
    }

    await this.users.delete({ id });

    return user;
  }

  findById(id: string): Promise<User | null> {
    return this.users.findOne({ where: { id }, relations: PROFILE_RELATIONS });
  }

  async getById(id: string): Promise<User> {
    const user = await this.findById(id);

    if (!user) {
      throw new NotFoundException('User not found.');
    }

    return user;
  }

  /**
   * Loads a profile even if the employee has been offboarded.
   *
   * For the screens that must be able to look at a former employee: the record a removed
   * person's page renders, and the restore that page offers. Without it the profile route
   * answers 404 the moment somebody is removed, which would make restoring them
   * unreachable from anywhere in the application.
   *
   * Deliberately a separate method rather than a flag on {@link getById}. Every other
   * caller of that -- sign-in, approval, role changes, attendance -- must keep answering
   * "no such user" for somebody who no longer works here, and a default parameter is one
   * careless call away from resurrecting them somewhere else.
   */
  async getByIdIncludingRemoved(id: string): Promise<User> {
    const user = await this.users.findOne({
      where: { id },
      relations: PROFILE_RELATIONS,
      withDeleted: true,
    });

    if (!user) {
      throw new NotFoundException('User not found.');
    }

    return user;
  }

  async list(options: ListUsersOptions): Promise<{ items: User[]; total: number }> {
    const base: FindOptionsWhere<UserEntity> = {
      ...(options.role ? { role: options.role } : {}),
      ...(options.status ? { status: options.status } : {}),
      ...(options.departmentId ? { departmentId: options.departmentId } : {}),
      ...(options.designationId ? { designationId: options.designationId } : {}),
      // `withDeleted` alone would return current and removed employees together. Pairing
      // it with an explicit "has been removed" clause is what makes this a separate view
      // rather than a contaminated one.
      ...(options.deleted ? { deletedAt: Not(IsNull()) } : {}),
    };

    // A search spans several columns, so it becomes one OR-ed clause per column rather
    // than a single object. `ILike` keeps the match case-insensitive in PostgreSQL.
    const where: FindOptionsWhere<UserEntity>[] = options.search
      ? // The company's identifier is searchable because it is the one people know each
        // other by; the generated code stays searchable so an old record can still be found.
        (['email', 'firstName', 'lastName', 'employeeId', 'employeeCode'] as const).map(
          (column) => ({
            ...base,
            [column]: ILike(`%${options.search}%`),
          }),
        )
      : [base];

    const [items, total] = await this.users.findAndCount({
      where,
      withDeleted: options.deleted ?? false,
      relations: PROFILE_RELATIONS,
      // Name order matches the directory's default "Name (A-Z)" sort.
      order: { firstName: 'ASC', lastName: 'ASC' },
      skip: (options.page - 1) * options.pageSize,
      take: options.pageSize,
    });

    return { items, total };
  }

  /**
   * The workforce: every active account except the administrators.
   *
   * An administrator is the person who runs the system rather than somebody whose
   * attendance the office tracks, and listing them on a board that answers "who is in"
   * mixed the two up -- an owner who never clocks in sat among the staff as permanently
   * absent, and the present-versus-total figures counted somebody nobody expected to be
   * there. Excluded here rather than in each caller, so the board, its counters and the
   * head count above them can never disagree about who is being counted.
   *
   * By role rather than by a flag on the row: the exclusion follows the account, so
   * promoting an employee to administrator removes them from the board and demoting them
   * puts them back, with nothing to remember to update.
   */
  findWorkforce(): Promise<User[]> {
    return this.users.find({
      where: { status: UserStatus.ACTIVE, role: Not(Role.ADMIN) },
      relations: PROFILE_RELATIONS,
      order: { firstName: 'ASC' },
    });
  }

  async update(id: string, input: UpdateUserInput): Promise<User> {
    try {
      return await this.applyUpdate(id, input);
    } catch (error) {
      if (databaseErrorCode(error) === PostgresErrorCode.UNIQUE_VIOLATION) {
        throw duplicateIdentifier(error);
      }

      throw error;
    }
  }

  private async applyUpdate(id: string, input: UpdateUserInput): Promise<User> {
    /*
     * The period is re-derived whenever anything it depends on moves.
     *
     * Three inputs feed it -- the type, the duration, and the joining date -- and a change to
     * any one of them makes a stored end date wrong. Correcting a joining date without this
     * would leave a probation ending relative to the old one, which is exactly the kind of
     * quietly stale figure the end date is computed rather than typed to avoid.
     */
    const touchesEmployment =
      input.employeeTypeId !== undefined ||
      input.employmentDurationMonths !== undefined ||
      input.employmentPeriodEndDate !== undefined ||
      input.joinedOn !== undefined;

    if (touchesEmployment) {
      const current = await this.getById(id);
      const employeeTypeId = input.employeeTypeId ?? current.employeeTypeId;

      if (employeeTypeId) {
        Object.assign(
          input,
          await this.resolveEmployment({
            employeeTypeId,
            joinedOn: input.joinedOn ?? current.joinedOn,
            employmentDurationMonths:
              input.employmentDurationMonths ?? current.employmentDurationMonths,
            // What they were on before. Only read when the incoming type needs no duration
            // of its own, which is exactly the promotion case.
            previousPeriodEndDate: current.employmentPeriodEndDate,
            // And what HR has just said about it, which takes precedence when they said
            // anything at all. Spread so that an absent field stays absent rather than
            // arriving as an explicit undefined that reads like a deliberate "no period".
            ...(input.employmentPeriodEndDate !== undefined
              ? { periodEndDate: input.employmentPeriodEndDate }
              : {}),
          }),
        );
      }
    }

    await this.users.update({ id }, input);

    return this.getById(id);
  }

  /**
   * Changes an access level, and forgets the exceptions made under the old one.
   *
   * The overrides were decisions about a person *in a role*: "this HR user may not touch the
   * attendance policy", "this employee may approve leave". Moved to another role, the
   * revocation names a capability the new role never had and the grant may be exactly what
   * the new role already gives; neither means what it meant. Starting again from the new
   * role's defaults is the only reading that cannot surprise anyone, and the screen that
   * changes a level says so.
   */
  async updateRole(id: string, role: Role): Promise<User> {
    await this.dataSource.transaction(async (manager) => {
      await manager.getRepository(UserEntity).update({ id }, { role });
      await manager.getRepository(UserPermissionOverrideEntity).delete({ userId: id });
    });

    return this.getById(id);
  }

  /** This person's stored exceptions to their role's defaults, in catalogue order. */
  async permissionOverridesFor(userId: string): Promise<PermissionOverride[]> {
    const rows = await this.overrides.find({ where: { userId } });
    const byPermission = new Map(rows.map((row) => [row.permission, row.granted]));

    return ALL_PERMISSIONS.filter((permission) => byPermission.has(permission)).map(
      (permission) => ({ permission, granted: byPermission.get(permission) === true }),
    );
  }

  /**
   * Applies a batch of changes to one person's overrides.
   *
   * Each change is one of three things: grant, revoke, or forget -- and "forget" (a null
   * `granted`) is what returns the capability to the role's defaults, which is why the row is
   * deleted rather than written as whatever the default happens to be. The stored table is
   * then always exactly the set of differences, and a person on their defaults has no rows.
   *
   * One transaction, so a screen that flips several switches and saves once cannot be left
   * half applied.
   */
  async setPermissionOverrides(
    userId: string,
    changes: readonly PermissionChange[],
    changedById: string,
  ): Promise<PermissionOverride[]> {
    await this.dataSource.transaction(async (manager) => {
      const repository = manager.getRepository(UserPermissionOverrideEntity);

      for (const change of changes) {
        if (change.granted === null) {
          await repository.delete({ userId, permission: change.permission });
          continue;
        }

        await repository.upsert(
          { userId, permission: change.permission, granted: change.granted, changedById },
          { conflictPaths: ['userId', 'permission'] },
        );
      }
    });

    return this.permissionOverridesFor(userId);
  }

  async updateStatus(id: string, status: UserStatus): Promise<User> {
    await this.users.update({ id }, { status });

    return this.getById(id);
  }

  /**
   * Offboards an employee: the row stays, stamped with the moment it stopped counting.
   *
   * A soft delete because the row is referenced by attendance records, leave requests,
   * approvals, announcements, and audit entries. Removing it would either fail on those
   * foreign keys or, worse, cascade -- deleting the attendance history of a month that
   * has already been reported on. What the organisation wants is for somebody to stop
   * appearing, not for last quarter to change shape.
   *
   * Returns the row as it was, because the caller needs the old values for the audit
   * entry and the response, and reading it back afterwards would find nothing.
   */
  async softDelete(id: string): Promise<User> {
    const user = await this.getById(id);

    if (user.status === UserStatus.PENDING) {
      // Pending signups have their own path, which deletes outright: the row owns no
      // history, and leaving it behind would keep the address reserved forever.
      throw new ConflictException({
        code: 'SIGNUP_NOT_APPROVED',
        message:
          'This signup has not been approved yet. Reject it from the approvals queue instead.',
      });
    }

    await this.users.softDelete({ id });

    return user;
  }

  /** Brings back an offboarded employee, with their history and employee code intact. */
  async restore(id: string): Promise<User> {
    const existing = await this.users.findOne({
      where: { id },
      relations: PROFILE_RELATIONS,
      withDeleted: true,
    });

    if (!existing) {
      throw new NotFoundException('User not found.');
    }

    if (existing.deletedAt === null) {
      throw new ConflictException({
        code: 'USER_NOT_DELETED',
        message: 'This employee has not been removed.',
      });
    }

    await this.users.restore({ id });

    return this.getById(id);
  }

  /**
   * Deletes a removed employee for good.
   *
   * Only somebody already removed: removal is the step that can be undone, and this is the
   * one after it that cannot, so it is never a single click from an active account.
   *
   * Everything that is theirs goes with them -- attendance, leave, balances, sessions,
   * notifications, votes, permission overrides -- by the foreign keys' own cascades. Where
   * they appear as somebody else's approver or editor, the reference is cleared and the
   * record stays. What they wrote for everybody (announcements, events, polls) is kept and
   * credited to `actorId`, the administrator deleting them, rather than deleted with them:
   * a company event should not vanish from the calendar because its author left.
   *
   * A few columns name a user without a foreign key; they are tidied here by hand, inside
   * the same transaction, so nothing is left pointing at a row that no longer exists.
   * The audit log is the exception and is left alone: it is the record that this happened.
   *
   * The row is locked first and its removed state read under the lock, so a restore racing
   * this request either wins outright or finds nothing to restore.
   */
  async purge(
    id: string,
    actorId: string,
    confirmName: string,
  ): Promise<{
    user: User;
    reassigned: { announcements: number; events: number; polls: number };
  }> {
    return this.dataSource.transaction(async (manager) => {
      const locked = await manager
        .getRepository(UserEntity)
        .createQueryBuilder('user')
        .withDeleted()
        .setLock('pessimistic_write')
        .where('user.id = :id', { id })
        .getOne();

      if (!locked) {
        throw new NotFoundException('User not found.');
      }

      if (locked.deletedAt === null) {
        throw new ConflictException({
          code: 'USER_NOT_REMOVED',
          message:
            'Remove this employee first. Only a removed employee can be deleted permanently.',
        });
      }

      const fullName = `${locked.firstName} ${locked.lastName}`.trim();

      if (normaliseName(confirmName) !== normaliseName(fullName)) {
        throw new BadRequestException({
          code: 'PURGE_CONFIRMATION_MISMATCH',
          message: `Type the employee's full name, ${fullName}, to confirm.`,
        });
      }

      // Read with relations only now, under the lock, for the audit entry and the response.
      const user = await manager.getRepository(UserEntity).findOneOrFail({
        where: { id },
        relations: PROFILE_RELATIONS,
        withDeleted: true,
      });

      const credit = { createdById: actorId };
      const announcements = await manager.update(AnnouncementEntity, { createdById: id }, credit);
      const events = await manager.update(CompanyEventEntity, { createdById: id }, credit);
      const polls = await manager.update(PollEntity, { createdById: id }, credit);

      // No foreign key behind these, so the database would not tidy them itself.
      await manager.delete(ReminderDeliveryEntity, { userId: id });
      await manager.delete(TelegramLinkTokenEntity, { userId: id });
      await manager.update(AttendanceSessionEntity, { startedById: id }, { startedById: null });
      await manager.update(AttendanceSessionEntity, { endedById: id }, { endedById: null });
      await manager.update(HolidayEntity, { createdById: id }, { createdById: null });
      await manager.update(
        LeaveBalanceTransactionEntity,
        { createdById: id },
        { createdById: null },
      );

      await manager.delete(UserEntity, { id });

      return {
        user,
        reassigned: {
          announcements: announcements.affected ?? 0,
          events: events.affected ?? 0,
          polls: polls.affected ?? 0,
        },
      };
    });
  }

  async setPassword(id: string, passwordHash: string, mustChangePassword: boolean): Promise<User> {
    await this.users.update({ id }, { passwordHash, mustChangePassword });

    return this.getById(id);
  }

  countByRole(role: Role): Promise<number> {
    return this.users.countBy({ role, status: UserStatus.ACTIVE });
  }

  /**
   * How many people the workforce board is about, counted the same way it lists them.
   *
   * Administrators excluded, matching {@link findWorkforce}. The head count sits directly
   * above "present today", which comes from the board: counting a wider population here
   * than the board counts there would put two figures side by side that cannot be compared.
   */
  countWorkforce(): Promise<number> {
    return this.users.countBy({ status: UserStatus.ACTIVE, role: Not(Role.ADMIN) });
  }

  /**
   * Signups waiting for somebody to admit or reject them.
   *
   * A count rather than the rows: the dashboard says how many are waiting and links to the
   * screen that handles them, and loading the people to render a number would be work thrown
   * away on every dashboard the organisation opens.
   */
  countPendingSignups(): Promise<number> {
    return this.users.countBy({ status: UserStatus.PENDING });
  }

  /**
   * Everybody who can be picked from a list of people: active accounts, by name.
   *
   * Unpaginated on purpose. Every caller is a picker that has to offer the whole
   * organisation, and paging one is how a name goes missing -- asking the paged list for a
   * large page instead is worse, because it is refused above the page-size cap and the picker
   * silently renders no options at all.
   *
   * Administrators included, unlike {@link findWorkforce}. That list answers "who is the
   * workforce" for a head count; this one answers "who could this be", and anybody may be
   * somebody's manager.
   */
  directory(): Promise<User[]> {
    return this.users.find({
      where: { status: UserStatus.ACTIVE },
      relations: PROFILE_RELATIONS,
      order: { firstName: 'ASC', lastName: 'ASC' },
    });
  }

  /** The active people who report to somebody, by name, for a manager's pickers. */
  reportsOf(managerUserId: string): Promise<User[]> {
    return this.users.find({
      where: { managerUserId, status: UserStatus.ACTIVE },
      relations: PROFILE_RELATIONS,
      order: { firstName: 'ASC', lastName: 'ASC' },
    });
  }

  /** Who decides this person's leave. The one question the rest of the system asks. */
  async routeLeaveFor(userId: string): Promise<LeaveRoute> {
    const [user, overrides] = await Promise.all([
      this.users.findOne({
        where: { id: userId },
        select: { id: true, managerUserId: true, role: true },
      }),
      this.overrides.find({ where: { userId } }),
    ]);

    if (!user) {
      return routeLeaveApproval(userId, null, false);
    }

    // Whether they decide leave themselves, which is what sends their own request past HR
    // to an administrator. Read from the effective capabilities rather than from the role,
    // so somebody granted `leave:approve` by hand is routed like the HR user they now are.
    const permissions = effectivePermissionsFor({
      role: user.role,
      permissionOverrides: overrides,
    });

    return routeLeaveApproval(
      userId,
      user.managerUserId,
      permissions.includes(Permission.LEAVE_APPROVE),
      permissions.includes(Permission.PERMISSION_MANAGE),
    );
  }

  /** Who is named as this person's manager, for the handover and the suggested dates. */
  async managerIdOf(userId: string): Promise<string | null> {
    const user = await this.users.findOne({
      where: { id: userId },
      select: { id: true, managerUserId: true },
    });

    return user?.managerUserId ?? null;
  }

  /**
   * Everybody who decides leave: the holders of `leave:approve`.
   *
   * Read by the approval queue to work out whose requests an HR user may answer, since the
   * requests of anybody on this list are an administrator's to decide rather than theirs.
   */
  async leaveDeciderIds(): Promise<string[]> {
    const [people, overrides] = await Promise.all([
      this.users.find({ where: { status: UserStatus.ACTIVE }, select: { id: true, role: true } }),
      this.overrides.find({ where: { permission: Permission.LEAVE_APPROVE } }),
    ]);

    const byUser = new Map(overrides.map((override) => [override.userId, override]));

    return people
      .filter((person) => {
        const override = byUser.get(person.id);

        return effectivePermissionsFor({
          role: person.role,
          permissionOverrides: override ? [override] : [],
        }).includes(Permission.LEAVE_APPROVE);
      })
      .map((person) => person.id);
  }

  /**
   * The people whose leave this person decides: their reports.
   *
   * Includes them when they are their own manager, which is the whole of that arrangement --
   * their own request belongs in their own queue and nowhere else.
   *
   * Ids rather than rows, because that is what both callers want: one filters a query by
   * them, the other addresses a notification. An empty list is a real answer rather than a
   * missing one -- somebody who manages nobody has an empty queue.
   */
  async reportIdsOf(managerUserId: string): Promise<string[]> {
    const reports = await this.users.find({
      where: { managerUserId, status: UserStatus.ACTIVE },
      select: { id: true },
    });

    return reports.map((report) => report.id);
  }

  /**
   * Everybody whose leave falls to HR: active people with no manager named.
   *
   * The counterpart to {@link reportIdsOf} for the fallback route, so HR's oversight list can
   * hold exactly the people whose leave routes to them and nobody a manager is responsible
   * for.
   */
  async unmanagedIds(): Promise<string[]> {
    const people = await this.users.find({
      where: { managerUserId: IsNull(), status: UserStatus.ACTIVE },
      select: { id: true },
    });

    return people.map((person) => person.id);
  }

  /**
   * Names somebody's manager, or clears it.
   *
   * Refuses a chain that would loop -- A reporting to B who reports back to A -- because a
   * cycle is not a reporting line and the routing would be answering a question about a
   * hierarchy that does not exist. Pointing at yourself is the one cycle allowed, and it is
   * the deliberate one: it means nobody sits above you, and your leave is yours to approve.
   */
  async setManager(userId: string, managerUserId: string | null): Promise<User> {
    const user = await this.getById(userId);

    if (managerUserId && managerUserId !== userId) {
      const manager = await this.users.findOne({
        where: { id: managerUserId },
        select: { id: true, status: true },
      });

      if (!manager) {
        throw new NotFoundException('That person no longer has an account.');
      }

      if (manager.status !== UserStatus.ACTIVE) {
        throw new BadRequestException('Only an active account can be somebody’s manager.');
      }

      await this.assertNoReportingCycle(userId, managerUserId);
    }

    if (user.managerUserId === managerUserId) {
      return user;
    }

    await this.users.update({ id: userId }, { managerUserId });

    return this.getById(userId);
  }

  /**
   * Refuses a manager who already reports, directly or at a remove, to the person being
   * given one.
   *
   * Walked rather than checked one level deep, because a two-step loop is just as broken as a
   * one-step one and is far easier to create by accident. The walk is bounded by the number
   * of people it has already seen, so a cycle that somehow exists in the data stops it rather
   * than hanging the request.
   */
  private async assertNoReportingCycle(userId: string, managerUserId: string): Promise<void> {
    const seen = new Set<string>([userId]);
    let current: string | null = managerUserId;

    while (current && !seen.has(current)) {
      seen.add(current);

      const above: { managerUserId: string | null } | null = await this.users.findOne({
        where: { id: current },
        select: { id: true, managerUserId: true },
      });

      // Somebody who is their own manager terminates the chain rather than looping it.
      current = above?.managerUserId === current ? null : (above?.managerUserId ?? null);
    }

    if (current === userId) {
      throw new BadRequestException('That would make the reporting line loop back on itself.');
    }
  }

  /**
   * The attendance rules that applied to a user on a given date.
   *
   * Resolved through the user's own policy when they have one and the organisation's
   * default otherwise, then narrowed to the version in force on that date, so a record
   * written today and one written last year are each judged by their own rules.
   */
  async resolvePolicyVersion(
    user: Pick<UserEntity, 'attendancePolicyId'>,
    onDate: string,
    manager?: EntityManager,
  ): Promise<AttendancePolicyVersionEntity | null> {
    const scope = manager ?? this.dataSource.manager;
    const policyId =
      user.attendancePolicyId ??
      (
        await scope
          .getRepository(AttendancePolicyEntity)
          .findOne({ where: { isDefault: true, isActive: true } })
      )?.id;

    if (!policyId) {
      return null;
    }

    return scope.getRepository(AttendancePolicyVersionEntity).findOne({
      where: {
        policyId,
        effectiveFrom: LessThanOrEqual(onDate),
        /*
         * Open-ended, or not yet superseded on the date in question.
         *
         * `MoreThan`, and the direction matters. When a new version is written, the
         * outgoing one has its `effectiveTo` set to the newcomer's `effectiveFrom` -- so a
         * version covers a date while `effectiveFrom <= date < effectiveTo`, and the
         * boundary date itself belongs to the new version.
         *
         * This clause read `LessThanOrEqual` until the second version made it observable:
         * that asks for versions which had already *ended* by the date, so a date before
         * the current version began matched nothing at all. Attendance and leave then fell
         * back to their hard-coded weekday defaults for every historical date, silently,
         * which is precisely what versioning the policy exists to prevent.
         */
        effectiveTo: Or(IsNull(), MoreThan(onDate)) as never,
      },
      order: { effectiveFrom: 'DESC', version: 'DESC' },
    });
  }

  /** Clears the lockout counters and stamps the login. Called after a successful sign-in. */
  async recordSuccessfulLogin(id: string, passwordHash?: string): Promise<User> {
    await this.users.update(
      { id },
      {
        failedLoginAttempts: 0,
        lockedUntil: null,
        lastLoginAt: new Date(),
        ...(passwordHash ? { passwordHash } : {}),
      },
    );

    return this.getById(id);
  }

  /**
   * Increments the failure counter and applies a lock once the threshold is reached.
   * Returns the updated row so the caller can react to a lock it just triggered.
   */
  async recordFailedLogin(id: string, maxAttempts: number, lockoutMinutes: number): Promise<User> {
    // Incremented in SQL rather than read-modify-write, so concurrent failed attempts
    // cannot each observe the same starting count and under-report the total.
    await this.users.increment({ id }, 'failedLoginAttempts', 1);
    const user = await this.getById(id);

    if (user.failedLoginAttempts < maxAttempts) {
      return user;
    }

    await this.users.update(
      { id },
      {
        lockedUntil: new Date(Date.now() + lockoutMinutes * 60_000),
        failedLoginAttempts: 0,
      },
    );

    return this.getById(id);
  }
}

/**
 * Names the duplicated identifier, rather than reporting that something already exists.
 *
 * `users` is unique on the email address and on the company's employee identifier, and the
 * caller changes a different field depending on which one collided -- so a single "already
 * registered" message would send them to the wrong one half the time. The index name is the
 * only thing PostgreSQL gives us to tell them apart, which is why the entity names it
 * explicitly instead of letting TypeORM derive one.
 */
function duplicateIdentifier(error: unknown): ConflictException {
  if (databaseErrorConstraint(error) === 'uq_users_employee_id') {
    return new ConflictException({
      code: 'EMPLOYEE_ID_ALREADY_USED',
      message: 'Another employee already has this employee ID. Every ID has to be unique.',
    });
  }

  return new ConflictException({
    code: AuthErrorCode.EMAIL_ALREADY_REGISTERED,
    message: 'An account with this email already exists.',
  });
}

/**
 * Whether a stored avatar came from Google's own image host.
 *
 * Parsed rather than matched as a substring: `evil.com/lh3.googleusercontent.com` contains
 * the string but is not the host, and a check that can be fooled by a path is not a check.
 */
function isGoogleAvatar(url: string): boolean {
  try {
    return new URL(url).hostname.endsWith('.googleusercontent.com');
  } catch {
    // Not a URL at all, so it is not Google's -- leave it alone.
    return false;
  }
}

/** A name compared the way a person types it: case, and runs of spaces, do not matter. */
function normaliseName(name: string): string {
  return name.trim().replace(/\s+/g, ' ').toLocaleLowerCase();
}
