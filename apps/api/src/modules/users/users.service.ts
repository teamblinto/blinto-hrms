import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  DataSource,
  ILike,
  IsNull,
  LessThanOrEqual,
  Or,
  Repository,
  type EntityManager,
  type FindOptionsWhere,
} from 'typeorm';

import { databaseErrorCode, PostgresErrorCode } from '../../database/database-error';
import { nextEmployeeCode } from '../../database/employee-code';
import {
  AttendancePolicyEntity,
  AttendancePolicyVersionEntity,
  UserEntity,
  type User,
} from '../../database/entities';
import { Role, UserStatus } from '../../database/enums';
import { AuthErrorCode } from '../auth/auth.constants';

export interface CreateUserInput {
  email: string;
  passwordHash: string;
  firstName: string;
  lastName: string;
  role?: Role;
  phone?: string | null;
  departmentId?: string | null;
  designationId?: string | null;
  joinedOn?: string | null;
  mustChangePassword?: boolean;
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
  role: Role;
  departmentId: string | null;
  designationId: string | null;
  joinedOn: string | null;
  approvedById: string;
}

export interface UpdateUserInput {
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
    private readonly dataSource: DataSource,
  ) {}

  /**
   * Creates an active account outright, with a password and an employee code.
   *
   * Only seeding uses this now -- everybody else arrives through {@link createPendingFromGoogle}
   * and gets their code at approval. It stays because the very first administrator cannot
   * be approved by anyone.
   */
  async create(input: CreateUserInput): Promise<User> {
    try {
      return await this.dataSource.transaction(async (manager) => {
        const repository = manager.getRepository(UserEntity);
        const user = repository.create({
          employeeCode: await nextEmployeeCode(manager),
          email: input.email,
          passwordHash: input.passwordHash,
          firstName: input.firstName,
          lastName: input.lastName,
          phone: input.phone ?? null,
          departmentId: input.departmentId ?? null,
          designationId: input.designationId ?? null,
          joinedOn: input.joinedOn ?? null,
          role: input.role ?? Role.EMPLOYEE,
          mustChangePassword: input.mustChangePassword ?? false,
        });

        const saved = await repository.save(user);

        return repository.findOneOrFail({
          where: { id: saved.id },
          relations: PROFILE_RELATIONS,
        });
      });
    } catch (error) {
      // A unique violation here can only be the email index: the employee code comes
      // from a sequence that never repeats.
      if (databaseErrorCode(error) === PostgresErrorCode.UNIQUE_VIOLATION) {
        throw new ConflictException({
          code: AuthErrorCode.EMAIL_ALREADY_REGISTERED,
          message: 'An account with this email already exists.',
        });
      }

      throw error;
    }
  }

  findByEmail(email: string): Promise<User | null> {
    return this.users.findOne({ where: { email }, relations: PROFILE_RELATIONS });
  }

  findByGoogleSub(googleSub: string): Promise<User | null> {
    return this.users.findOne({ where: { googleSub }, relations: PROFILE_RELATIONS });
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
    await this.users.update(
      { id },
      { googleSub, ...(avatarUrl ? { avatarUrl } : {}) },
    );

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

  async list(options: ListUsersOptions): Promise<{ items: User[]; total: number }> {
    const base: FindOptionsWhere<UserEntity> = {
      ...(options.role ? { role: options.role } : {}),
      ...(options.status ? { status: options.status } : {}),
      ...(options.departmentId ? { departmentId: options.departmentId } : {}),
      ...(options.designationId ? { designationId: options.designationId } : {}),
    };

    // A search spans several columns, so it becomes one OR-ed clause per column rather
    // than a single object. `ILike` keeps the match case-insensitive in PostgreSQL.
    const where: FindOptionsWhere<UserEntity>[] = options.search
      ? (['email', 'firstName', 'lastName', 'employeeCode'] as const).map((column) => ({
          ...base,
          [column]: ILike(`%${options.search}%`),
        }))
      : [base];

    const [items, total] = await this.users.findAndCount({
      where,
      relations: PROFILE_RELATIONS,
      // Name order matches the directory's default "Name (A-Z)" sort.
      order: { firstName: 'ASC', lastName: 'ASC' },
      skip: (options.page - 1) * options.pageSize,
      take: options.pageSize,
    });

    return { items, total };
  }

  /** Every active account, for the workforce board and head counts. */
  findAllActive(): Promise<User[]> {
    return this.users.find({
      where: { status: UserStatus.ACTIVE },
      relations: PROFILE_RELATIONS,
      order: { firstName: 'ASC' },
    });
  }

  async update(id: string, input: UpdateUserInput): Promise<User> {
    await this.users.update({ id }, input);

    return this.getById(id);
  }

  async updateRole(id: string, role: Role): Promise<User> {
    await this.users.update({ id }, { role });

    return this.getById(id);
  }

  async updateStatus(id: string, status: UserStatus): Promise<User> {
    await this.users.update({ id }, { status });

    return this.getById(id);
  }

  async setPassword(id: string, passwordHash: string, mustChangePassword: boolean): Promise<User> {
    await this.users.update({ id }, { passwordHash, mustChangePassword });

    return this.getById(id);
  }

  countByRole(role: Role): Promise<number> {
    return this.users.countBy({ role, status: UserStatus.ACTIVE });
  }

  countActive(): Promise<number> {
    return this.users.countBy({ status: UserStatus.ACTIVE });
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
        // Open-ended, or not yet superseded on the date in question.
        effectiveTo: Or(IsNull(), LessThanOrEqual(onDate)) as never,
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
