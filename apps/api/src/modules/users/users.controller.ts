import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import type {
  AuthenticatedUser,
  PaginatedResponse,
  PendingSignup,
  PermissionOverride,
  PersonSummary,
  ProvisionedCredentials,
  PurgeEmployeeResult,
  UserPermissions,
} from '@repo/types';
import { ADMIN_ONLY_PERMISSIONS } from '@repo/types';

import { EventEmitter2 } from '@nestjs/event-emitter';

import { DomainEvent, type EmploymentChangedEvent } from '../../common/domain-events';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Permissions } from '../../common/decorators/permissions.decorator';
import type { RequestUser } from '../../common/types/request-user';
import { Role, UserStatus } from '../../database/enums';
import { AuditAction, AuditService } from '../audit/audit.service';
import { AuthenticatedUserDto, ProvisionedCredentialsDto } from '../auth/dto/auth-response.dto';
import { PasswordService } from '../auth/password.service';
import { TokenService } from '../auth/token.service';
import { NotificationEvent } from '../notifications/notification-events';
import { hasPermission, Permission } from '../rbac/permission';
import { canAssignRole, effectivePermissionsFor, outranks } from '../rbac/role-permissions';
import { ApproveSignupDto } from './dto/approve-signup.dto';
import { PurgeEmployeeDto } from './dto/purge-employee.dto';
import { CreateEmployeeDto, ListEmployeesDto, UpdateEmployeeDto } from './dto/employee.dto';
import { SetManagerDto } from './dto/manager.dto';
import { SetPermissionsDto, UserPermissionsDto } from './dto/permissions.dto';
import { UpdateUserRoleDto, UpdateUserStatusDto } from './dto/update-user-role.dto';
import { toAuthenticatedUser, toPersonSummary } from './user.mapper';
import { UsersService } from './users.service';

/**
 * Employee administration, and the reference example of how RBAC is applied in this
 * codebase: capability decorators for blanket rules, an explicit in-handler check for
 * the "or it is your own record" case that a decorator cannot express.
 */
@ApiTags('users')
@Controller({ path: 'users', version: '1' })
export class UsersController {
  constructor(
    private readonly users: UsersService,
    private readonly tokens: TokenService,
    private readonly passwords: PasswordService,
    private readonly bus: EventEmitter2,
    private readonly audit: AuditService,
  ) {}

  @Get()
  @Permissions(Permission.USER_LIST)
  @ApiOperation({ summary: 'The employee directory (Admin and HR)' })
  @ApiOkResponse({ type: AuthenticatedUserDto, isArray: true })
  @ApiForbiddenResponse({ description: 'Insufficient permissions.' })
  async list(@Query() query: ListEmployeesDto): Promise<PaginatedResponse<AuthenticatedUser>> {
    const { items, total } = await this.users.list({
      page: query.page,
      pageSize: query.pageSize,
      role: query.role,
      status: query.status,
      departmentId: query.departmentId,
      designationId: query.designationId,
      search: query.search,
      deleted: query.deleted,
    });

    return {
      items: items.map((user) => toAuthenticatedUser(user)),
      total,
      page: query.page,
      pageSize: query.pageSize,
      totalPages: Math.max(1, Math.ceil(total / query.pageSize)),
    };
  }

  @Post()
  @Permissions(Permission.USER_CREATE)
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary: 'Onboard an employee directly (Admin and HR)',
    description:
      'The second way an account comes into existence, alongside approving a Google signup. The person is entered here first and signs in with Google afterwards; their identity attaches on that first sign-in, matched on the address, and their photo arrives with it. No password is created and none is needed. The account is active immediately -- HR has already made the decision an approval would have made. The access levels on offer follow the same bound as everywhere else: an administrator may grant any, HR may grant HR or Employee.',
  })
  @ApiCreatedResponse({ type: AuthenticatedUserDto })
  @ApiForbiddenResponse({ description: 'The caller may not grant that access level.' })
  @ApiConflictResponse({ description: 'The address is already in use.' })
  async create(
    @Body() dto: CreateEmployeeDto,
    @CurrentUser() actor: RequestUser,
  ): Promise<AuthenticatedUser> {
    const role = dto.role ?? Role.EMPLOYEE;

    // Same bound as approving a signup, and for the same reason: the capability says HR may
    // create people, this says at what level.
    this.assertCanAssign(actor, role);
    await this.assertAddressAvailable(dto.email);

    const user = await this.users.create({
      email: dto.email,
      employeeId: dto.employeeId,
      ...(await this.users.resolveEmployment({
        employeeTypeId: dto.employeeTypeId,
        joinedOn: dto.joinedOn,
        employmentDurationMonths: dto.employmentDurationMonths ?? null,
        // Somebody whose probation ended before this system existed: entered as permanent,
        // with the day it ended, so annual leave counts from there and not from a joining
        // date that may be years earlier.
        periodEndDate: dto.employmentPeriodEndDate ?? null,
      })),
      firstName: dto.firstName,
      lastName: dto.lastName,
      role,
      // No password at all. Google is the credential, and a password nobody chose would only
      // be one more thing to hand over and to leak.
      passwordHash: null,
      phone: dto.phone ?? null,
      departmentId: dto.departmentId ?? null,
      designationId: dto.designationId ?? null,
      joinedOn: dto.joinedOn,
      approvedById: actor.id,
    });

    await this.audit.record({
      actorUserId: actor.id,
      action: AuditAction.EMPLOYEE_CREATED,
      entityType: 'user',
      entityId: user.id,
      newValues: { email: user.email, role, via: 'hr-onboarding' },
    });

    // Their entitlement, straight away. Somebody onboarded now may have joined years ago,
    // and a leave balance reading zero until the next hourly pass looks like a broken import
    // rather than a figure on its way.
    this.bus.emit(DomainEvent.EMPLOYMENT_CHANGED, {
      userId: user.id,
    } satisfies EmploymentChangedEvent);

    // The same event an approved signup emits, so the workforce board and the bell treat
    // both routes in as the one thing they are: somebody joined.
    this.bus.emit(NotificationEvent.EMPLOYEE_JOINED, {
      userId: user.id,
      employeeName: `${user.firstName} ${user.lastName}`.trim(),
      employeeId: user.employeeId ?? '',
    });

    return toAuthenticatedUser(user);
  }

  @Get('signups')
  @Permissions(Permission.SIGNUP_APPROVE)
  @ApiOperation({
    summary: 'Google signups waiting on a decision (Admin and HR)',
    description:
      'Oldest first. These rows hold an identity and nothing else -- no employee code, no meaningful role -- until one of them is approved.',
  })
  listSignups(): Promise<PendingSignup[]> {
    return this.users.findPending().then((rows) =>
      rows.map((row) => ({
        id: row.id,
        email: row.email,
        firstName: row.firstName,
        lastName: row.lastName,
        fullName: `${row.firstName} ${row.lastName}`.trim(),
        avatarUrl: row.avatarUrl,
        createdAt: row.createdAt.toISOString(),
      })),
    );
  }

  @Post('signups/:id/approve')
  @Permissions(Permission.SIGNUP_APPROVE)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Admit a signup and configure the account (Admin and HR)',
    description:
      'This is where the access level, department, designation, and employee code are decided -- the account has none of them until now. The levels on offer depend on the approver: an administrator may grant any, HR may grant HR or Employee, and nobody may grant a level they do not hold themselves.',
  })
  @ApiOkResponse({ type: AuthenticatedUserDto })
  @ApiForbiddenResponse({ description: 'The approver may not grant that access level.' })
  async approveSignup(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ApproveSignupDto,
    @CurrentUser() actor: RequestUser,
  ): Promise<AuthenticatedUser> {
    const role = dto.role ?? Role.EMPLOYEE;

    // The capability decorator lets HR through, because HR may admit people. Which level
    // the approval may grant is a separate bound, checked here where the requested role
    // is actually known: HR up to HR, administrators to anything.
    this.assertCanAssign(actor, role);

    const user = await this.users.approveSignup(id, {
      employeeId: dto.employeeId,
      employeeTypeId: dto.employeeTypeId,
      employmentDurationMonths: dto.employmentDurationMonths ?? null,
      employmentPeriodEndDate: dto.employmentPeriodEndDate ?? null,
      role,
      departmentId: dto.departmentId ?? null,
      designationId: dto.designationId ?? null,
      joinedOn: dto.joinedOn,
      approvedById: actor.id,
    });

    await this.audit.record({
      actorUserId: actor.id,
      action: AuditAction.SIGNUP_APPROVED,
      entityType: 'user',
      entityId: user.id,
      newValues: { role, via: 'google-signup' },
    });

    // The approval is where the employment is configured, so it is also where entitlement
    // first becomes computable: the account had no type, no joining date and no period
    // until a moment ago.
    this.bus.emit(DomainEvent.EMPLOYMENT_CHANGED, {
      userId: user.id,
    } satisfies EmploymentChangedEvent);

    // Announced only now. A signup is not news until somebody has decided it is real, and
    // this is the same event the workforce board and the bell already understand.
    this.bus.emit(NotificationEvent.EMPLOYEE_JOINED, {
      userId: user.id,
      employeeName: `${user.firstName} ${user.lastName}`.trim(),
      employeeId: user.employeeId ?? '',
    });

    return toAuthenticatedUser(user);
  }

  @Delete('signups/:id')
  @Permissions(Permission.SIGNUP_APPROVE)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'Reject a signup and delete it (Admin and HR)',
    description:
      'A hard delete, unlike offboarding: a pending row owns no attendance or leave, and leaving it behind would block the address if the person were later meant to join.',
  })
  @ApiNoContentResponse({ description: 'The signup has been removed.' })
  async rejectSignup(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser('id') actorUserId: string,
  ): Promise<void> {
    const user = await this.users.rejectSignup(id);

    await this.audit.record({
      actorUserId,
      action: AuditAction.SIGNUP_REJECTED,
      entityType: 'user',
      entityId: id,
      oldValues: { email: user.email, via: 'google-signup' },
    });
  }

  /**
   * Every active person, by name, for a picker that must offer the whole organisation.
   *
   * Separate from the paged list because it answers a different question. That one is a
   * directory somebody browses; this is the set of people a dropdown may contain, and a
   * dropdown that pages is a dropdown with names missing from it.
   */
  @Get('directory')
  @Permissions(Permission.USER_LIST)
  @ApiOperation({ summary: 'Every active person, for pickers' })
  async directory(): Promise<PersonSummary[]> {
    return (await this.users.directory()).map((person) => toPersonSummary(person));
  }

  /**
   * The people who report to the caller, for a manager's pickers.
   *
   * A manager does not hold the workforce list, and does not need it: the attendance screen
   * offers them their own reports and nobody else, which is exactly the set the server would
   * let them read. Themselves excluded, even when they are their own manager -- every picker
   * that uses this already puts the caller first.
   */
  @Get('reports')
  @Permissions(Permission.LEAVE_APPROVE_REPORTS)
  @ApiOperation({ summary: 'Your direct reports, for pickers' })
  async reports(@CurrentUser() actor: RequestUser): Promise<PersonSummary[]> {
    return (await this.users.reportsOf(actor.id))
      .filter((person) => person.id !== actor.id)
      .map((person) => toPersonSummary(person));
  }

  @Get('me')
  @Permissions(Permission.USER_READ_SELF)
  @ApiOperation({ summary: 'Your own profile' })
  @ApiOkResponse({ type: AuthenticatedUserDto })
  me(@CurrentUser() actor: RequestUser): Promise<AuthenticatedUser> {
    return this.findOne(actor.id, actor);
  }

  @Patch('me')
  @Permissions(Permission.USER_UPDATE_SELF)
  @ApiOperation({ summary: 'Update your own profile' })
  @ApiOkResponse({ type: AuthenticatedUserDto })
  async updateMe(
    @Body() dto: UpdateEmployeeDto,
    @CurrentUser() actor: RequestUser,
  ): Promise<AuthenticatedUser> {
    /*
     * The profile is self-service; the employment is not.
     *
     * Department, job title, joining date and employee ID describe the employment rather than
     * the person. The ID especially: it is what every screen identifies somebody by, and an
     * employee editing their own would be editing the company's record of who they are.
     *
     * The employment type and its dates belong on the same list, and were missing from it.
     * They decide annual leave -- the type says whether any is earned and after what
     * qualifying period, and the period end is the day counting starts -- so an employee who
     * sent them here could move themselves from Probation to Full-Time, or state that their
     * probation ended on their joining date, and grant themselves the entitlement for every
     * month it actually carried none. The fields exist to be set by HR on somebody's record,
     * and this route is the one place where the record and the caller are the same person.
     */
    if (
      dto.departmentId !== undefined ||
      dto.designationId !== undefined ||
      dto.joinedOn !== undefined ||
      dto.employeeId !== undefined ||
      dto.employeeTypeId !== undefined ||
      dto.employmentDurationMonths !== undefined ||
      dto.employmentPeriodEndDate !== undefined
    ) {
      throw new ForbiddenException(
        'Department, job title, joining date, employee ID, and employment type can only be changed by HR.',
      );
    }

    return toAuthenticatedUser(await this.users.update(actor.id, dto));
  }

  @Get(':id')
  @ApiOperation({ summary: 'Fetch an employee; anyone may fetch their own record' })
  @ApiOkResponse({ type: AuthenticatedUserDto })
  @ApiNotFoundResponse({ description: 'User not found.' })
  async findOne(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() actor: RequestUser,
  ): Promise<AuthenticatedUser> {
    // Expressed here rather than as a decorator because the rule depends on the
    // requested id, which guards cannot see without duplicating routing knowledge.
    const readsAnyone = hasPermission(actor, Permission.USER_READ_ANY);

    if (id !== actor.id && !readsAnyone) {
      throw new ForbiddenException('You may only view your own profile.');
    }

    // HR and administrators can open a former employee's record; everybody else gets the
    // ordinary lookup, which cannot see one. Reading your own is unaffected either way --
    // a removed account holds no session, so it is never the caller.
    const user = readsAnyone
      ? await this.users.getByIdIncludingRemoved(id)
      : await this.users.getById(id);
    const policyVersion = await this.users.resolvePolicyVersion(
      user,
      new Date().toISOString().slice(0, 10),
    );

    return toAuthenticatedUser(user, { shiftStartTime: policyVersion?.workStartTime ?? null });
  }

  @Patch(':id')
  @Permissions(Permission.USER_UPDATE_ANY)
  @ApiOperation({ summary: "Update an employee's profile (Admin and HR)" })
  @ApiOkResponse({ type: AuthenticatedUserDto })
  async update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateEmployeeDto,
    @CurrentUser('id') actorUserId: string,
  ): Promise<AuthenticatedUser> {
    const updated = await this.users.update(id, dto);

    /*
     * Annual leave is recomputed now rather than on the hour.
     *
     * Four fields on this DTO decide it -- the type, the duration, the joining date, and the
     * day a qualifying period ended -- and the entitlement is stored, not derived per
     * request. Without this, HR records that somebody's probation ended in 2025 and the
     * balance goes on reading as though it counted from their joining date until the hourly
     * pass catches up, which reads as the edit having failed.
     *
     * Over the bus rather than by calling the entitlement service: the leave module already
     * depends on this one for the roster, so the direct call would be a cycle.
     */
    if (
      dto.employeeTypeId !== undefined ||
      dto.employmentDurationMonths !== undefined ||
      dto.employmentPeriodEndDate !== undefined ||
      dto.joinedOn !== undefined
    ) {
      this.bus.emit(DomainEvent.EMPLOYMENT_CHANGED, {
        userId: id,
      } satisfies EmploymentChangedEvent);
    }

    await this.audit.record({
      actorUserId,
      action: AuditAction.EMPLOYEE_UPDATED,
      entityType: 'user',
      entityId: id,
      newValues: dto as Record<string, unknown>,
    });

    return toAuthenticatedUser(updated);
  }

  @Post(':id/reset-password')
  @Permissions(Permission.USER_RESET_PASSWORD)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Issue a new temporary password (Admin)',
    description: 'Every session belonging to the account is revoked immediately.',
  })
  @ApiOkResponse({ type: ProvisionedCredentialsDto })
  async resetPassword(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser('id') actorUserId: string,
  ): Promise<ProvisionedCredentials> {
    const temporaryPassword = this.passwords.generateTemporaryPassword();
    const user = await this.users.setPassword(
      id,
      await this.passwords.hash(temporaryPassword),
      true,
    );

    // A reset exists because the old credentials are in doubt; leaving live sessions
    // running would defeat it.
    await this.tokens.revokeAllForUser(id);
    await this.audit.record({
      actorUserId,
      action: AuditAction.EMPLOYEE_PASSWORD_RESET,
      entityType: 'user',
      entityId: id,
    });

    return { employee: toAuthenticatedUser(user), temporaryPassword };
  }

  /**
   * Who this person reports to.
   *
   * Its own endpoint rather than a field on the employee form, because it is not an ordinary
   * detail: naming a manager hands that manager an approval queue, so it carries its own
   * capability and leaves its own line in the audit trail. Somebody reading that trail after
   * a disputed approval is looking for exactly this entry.
   */
  @Patch(':id/manager')
  @Permissions(Permission.USER_MANAGE_MANAGER)
  @ApiOperation({
    summary: 'Choose who an employee reports to (Admin)',
    description:
      'Null returns their leave to HR. Their own id makes them their own manager, which is how somebody nobody sits above is recorded -- their leave then becomes theirs to approve.',
  })
  @ApiOkResponse({ type: AuthenticatedUserDto })
  async setManager(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SetManagerDto,
    @CurrentUser('id') actorUserId: string,
  ): Promise<AuthenticatedUser> {
    const before = await this.users.getById(id);
    const updated = await this.users.setManager(id, dto.managerUserId);

    await this.audit.record({
      actorUserId,
      action: AuditAction.EMPLOYEE_MANAGER_CHANGED,
      entityType: 'user',
      entityId: id,
      oldValues: { managerUserId: before.managerUserId },
      newValues: { managerUserId: dto.managerUserId },
    });

    return toAuthenticatedUser(updated);
  }

  @Patch(':id/role')
  @Permissions(Permission.USER_MANAGE_ROLES)
  @ApiOperation({
    summary: 'Change an access level (Admin, and HR up to HR)',
    description:
      'An administrator may set any level. HR may move somebody between Employee and HR, but may not grant Admin and may not change the level of an account that already holds it.',
  })
  @ApiOkResponse({ type: AuthenticatedUserDto })
  @ApiForbiddenResponse({ description: 'The caller may not grant or revoke that access level.' })
  async updateRole(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateUserRoleDto,
    @CurrentUser() actor: RequestUser,
  ): Promise<AuthenticatedUser> {
    if (id === actor.id) {
      // Prevents an administrator from accidentally removing their own access, and
      // removes the simplest path to an organisation with no administrator at all.
      throw new BadRequestException('You cannot change your own access level.');
    }

    const target = await this.users.getById(id);

    if (target.role === dto.role) {
      return toAuthenticatedUser(target);
    }

    // Asked twice, and both halves matter. The new level is the obvious one; the level
    // the account already holds is what stops HR demoting an administrator -- a level HR
    // cannot grant is one it cannot take away either.
    this.assertCanAssign(actor, dto.role);
    this.assertCanAssign(actor, target.role);

    await this.assertNotLastAdministrator(target.role, dto.role !== Role.ADMIN);

    const updated = await this.users.updateRole(id, dto.role);
    await this.audit.record({
      actorUserId: actor.id,
      action: AuditAction.EMPLOYEE_ROLE_CHANGED,
      entityType: 'user',
      entityId: id,
      oldValues: { role: target.role },
      newValues: { role: dto.role },
    });

    return toAuthenticatedUser(updated);
  }

  @Patch(':id/status')
  @Permissions(Permission.USER_MANAGE_STATUS)
  @ApiOperation({
    summary: 'Disable an account, or switch it back on (Admin, and HR for employees)',
    description:
      'A disabled account keeps its place in the directory and all of its history; it simply cannot sign in, and any session open at the time ends immediately. The caller must outrank the target: an administrator may disable HR and employees, HR may disable employees, and nobody may disable a peer.',
  })
  @ApiOkResponse({ type: AuthenticatedUserDto })
  @ApiForbiddenResponse({ description: 'The caller does not outrank the target.' })
  async updateStatus(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateUserStatusDto,
    @CurrentUser() actor: RequestUser,
  ): Promise<AuthenticatedUser> {
    if (id === actor.id) {
      throw new BadRequestException('You cannot change your own status.');
    }

    /*
     * `PENDING` is not a state this route may set.
     *
     * It means "signed up, nobody has decided yet", and it is where the approvals queue
     * gets its rows. Pushing an approved employee back into it would put a colleague of
     * several years into a list of strangers waiting to be let in, and the account would
     * lose its session with no obvious way to say what happened. Disabling is the action
     * somebody actually wants here, and it is reversible in one click.
     */
    if (dto.status === UserStatus.PENDING) {
      throw new BadRequestException(
        'An approved account cannot be moved back to pending. Disable it instead.',
      );
    }

    const target = await this.users.getById(id);

    if (target.status === dto.status) {
      return toAuthenticatedUser(target);
    }

    /*
     * Strictly senior, both ways.
     *
     * Checked for enabling as well as disabling, because the pair has to be symmetrical:
     * whoever may not switch an account off must not be able to switch it back on either,
     * or the same rule would depend on which state the account happened to be in.
     */
    this.assertOutranks(actor, target.role);

    if (dto.status === UserStatus.SUSPENDED) {
      await this.assertNotLastAdministrator(target.role, true);
    }

    const updated = await this.users.updateStatus(id, dto.status);

    if (dto.status === UserStatus.SUSPENDED) {
      // Suspension must take effect immediately, not when the current tokens expire.
      await this.tokens.revokeAllForUser(id);
    }

    await this.audit.record({
      actorUserId: actor.id,
      action: AuditAction.EMPLOYEE_STATUS_CHANGED,
      entityType: 'user',
      entityId: id,
      oldValues: { status: target.status },
      newValues: { status: dto.status },
    });

    return toAuthenticatedUser(updated);
  }

  @Delete(':id')
  @Permissions(Permission.USER_DELETE)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Offboard an employee (Admin and HR)',
    description:
      'A soft delete. The row survives, so attendance records, leave history, and past approvals keep meaning what they meant; the person stops appearing in the directory and can no longer sign in. Restorable. HR may offboard employees only.',
  })
  @ApiOkResponse({ type: AuthenticatedUserDto })
  @ApiForbiddenResponse({ description: 'HR attempted to offboard an HR or admin account.' })
  async remove(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() actor: RequestUser,
  ): Promise<AuthenticatedUser> {
    if (id === actor.id) {
      throw new BadRequestException('You cannot remove your own account.');
    }

    const target = await this.users.getById(id);

    // The same bound as an access-level change, for the same reason: offboarding is a way
    // to disable an account, so whoever may not grant a level may not remove somebody who
    // holds it. Without this, HR could switch off every administrator.
    this.assertCanAssign(actor, target.role);
    await this.assertNotLastAdministrator(target.role, true);

    const removed = await this.users.softDelete(id);

    // Immediately, not when the access token expires. The soft delete alone would leave a
    // live session able to keep working for the rest of its fifteen minutes.
    await this.tokens.revokeAllForUser(id);

    await this.audit.record({
      actorUserId: actor.id,
      action: AuditAction.EMPLOYEE_DELETED,
      entityType: 'user',
      entityId: id,
      oldValues: {
        email: removed.email,
        role: removed.role,
        status: removed.status,
        employeeId: removed.employeeId,
        employeeCode: removed.employeeCode,
      },
    });

    return toAuthenticatedUser(removed);
  }

  @Post(':id/restore')
  @Permissions(Permission.USER_DELETE)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Bring back an offboarded employee (Admin and HR)',
    description:
      'Undoes a removal, with the employee code and all history intact. Their sessions are not restored, so they sign in again.',
  })
  @ApiOkResponse({ type: AuthenticatedUserDto })
  async restore(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() actor: RequestUser,
  ): Promise<AuthenticatedUser> {
    const restored = await this.users.restore(id);

    // Checked after the restore rather than before, because the row cannot be read
    // through an ordinary lookup while it is still removed -- and the bound is the same
    // one: HR may not bring back an account whose level it could not have granted.
    try {
      this.assertCanAssign(actor, restored.role);
    } catch (error) {
      // Put it back the way it was. Restoring and then refusing would otherwise leave the
      // account live off the back of a request that was rejected.
      await this.users.softDelete(id);
      throw error;
    }

    await this.audit.record({
      actorUserId: actor.id,
      action: AuditAction.EMPLOYEE_RESTORED,
      entityType: 'user',
      entityId: id,
      newValues: { email: restored.email, role: restored.role, status: restored.status },
    });

    return toAuthenticatedUser(restored);
  }

  @Post(':id/purge')
  @Permissions(Permission.USER_PURGE)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Delete a removed employee permanently (Admin only)',
    description:
      'Cannot be undone. Only for an employee who has already been removed. Deletes their account with their attendance, leave, balances and sessions; clears their name from records they approved; and credits announcements, events and polls they wrote to the administrator deleting them. The body must carry their full name, typed out.',
  })
  @ApiConflictResponse({ description: 'The employee has not been removed first.' })
  @ApiBadRequestResponse({ description: 'The typed name does not match.' })
  async purge(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: PurgeEmployeeDto,
    @CurrentUser() actor: RequestUser,
  ): Promise<PurgeEmployeeResult> {
    if (id === actor.id) {
      throw new BadRequestException('You cannot delete your own account.');
    }

    const { reassigned, user } = await this.users.purge(id, actor.id, dto.confirmName);
    const fullName = `${user.firstName} ${user.lastName}`.trim();

    // No sessions to revoke: they were deleted with the row, by cascade, and every access
    // token is checked against a live session, so nothing they held still works.

    await this.audit.record({
      actorUserId: actor.id,
      action: AuditAction.EMPLOYEE_PURGED,
      entityType: 'user',
      entityId: id,
      // Enough to say who it was, and no more: the point of deleting somebody is that their
      // personal details stop being held, so neither their address nor their phone is kept.
      oldValues: {
        name: fullName,
        employeeId: user.employeeId,
        employeeCode: user.employeeCode,
        role: user.role,
        removedAt: user.deletedAt?.toISOString() ?? null,
      },
      newValues: { reassigned },
    });

    return { id, fullName, reassigned };
  }

  @Get(':id/permissions')
  @Permissions(Permission.PERMISSION_MANAGE)
  @ApiOperation({
    summary: "One person's access: their role's defaults, their overrides, and the result",
    description:
      'What the permission editor reads. `effective` is the list the guards enforce for this person; `overrides` is only the stored exceptions to their role, so an account on its defaults has none.',
  })
  @ApiOkResponse({ type: UserPermissionsDto })
  @ApiNotFoundResponse({ description: 'User not found.' })
  async permissions(@Param('id', ParseUUIDPipe) id: string): Promise<UserPermissions> {
    const user = await this.users.getById(id);

    return this.describePermissions(user);
  }

  @Put(':id/permissions')
  @Permissions(Permission.PERMISSION_MANAGE)
  @ApiOperation({
    summary: "Grant, revoke, or reset capabilities on one person's account (Admin)",
    description:
      "Each change names a capability and whether it is granted, revoked, or returned to the role's default. Applied together. An administrator's access cannot be edited, and `permission:manage` itself cannot be handed out.",
  })
  @ApiOkResponse({ type: UserPermissionsDto })
  @ApiForbiddenResponse({ description: 'The target is an administrator, or the caller themself.' })
  async setPermissions(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SetPermissionsDto,
    @CurrentUser() actor: RequestUser,
  ): Promise<UserPermissions> {
    if (id === actor.id) {
      // The same rule as changing your own level: an administrator's own access is not a
      // thing they adjust from inside it.
      throw new BadRequestException('You cannot change your own permissions.');
    }

    const target = await this.users.getById(id);

    if (target.role === Role.ADMIN) {
      // An administrator holds everything by definition, and the editor shows their switches
      // locked on. Refused here too, so a crafted request cannot store a revocation that the
      // resolver would ignore today and somebody might honour tomorrow.
      throw new ForbiddenException({
        code: 'INSUFFICIENT_PERMISSIONS',
        message: 'An administrator holds every permission. Change their access level instead.',
      });
    }

    if (dto.changes.some((change) => ADMIN_ONLY_PERMISSIONS.includes(change.permission))) {
      // Not delegable, in either direction: nobody below administrator holds these, so there
      // is nothing to revoke, and granting one would be minting an administrator by another
      // name.
      throw new ForbiddenException({
        code: 'INSUFFICIENT_PERMISSIONS',
        message:
          'Permission management and score adjustment stay with administrators and cannot be granted.',
      });
    }

    const before = await this.users.permissionOverridesFor(id);
    const overrides = await this.users.setPermissionOverrides(
      id,
      // The validator lets `granted` be absent; absent means "back to default", like null.
      dto.changes.map((change) => ({
        permission: change.permission,
        granted: change.granted ?? null,
      })),
      actor.id,
    );

    await this.audit.record({
      actorUserId: actor.id,
      action: AuditAction.EMPLOYEE_PERMISSIONS_CHANGED,
      entityType: 'user',
      entityId: id,
      oldValues: { overrides: before },
      newValues: { overrides },
    });

    return this.describePermissions(target, overrides);
  }

  private async describePermissions(
    user: Pick<RequestUser, 'id' | 'role'>,
    overrides?: PermissionOverride[],
  ): Promise<UserPermissions> {
    const stored = overrides ?? (await this.users.permissionOverridesFor(user.id));

    return {
      userId: user.id,
      role: user.role,
      effective: effectivePermissionsFor({ role: user.role, permissionOverrides: stored }),
      overrides: stored,
    };
  }

  /**
   * Refuses an address that cannot take a new account, with a reason worth reading.
   *
   * Both cases would otherwise surface as a unique-constraint violation reported as "already
   * exists", which is true and useless: what the caller needs to know is *which* of the two
   * situations they are in, because the way out is different for each.
   */
  private async assertAddressAvailable(email: string): Promise<void> {
    const removed = await this.users.findRemovedByEmail(email);

    if (removed) {
      throw new ConflictException({
        code: 'ACCOUNT_REMOVED',
        message:
          'A removed employee still holds this address. Restore them from the removed list instead, so their attendance and leave history comes back with them.',
      });
    }

    const existing = await this.users.findByEmail(email);

    if (existing?.status === UserStatus.PENDING) {
      throw new ConflictException({
        code: 'SIGNUP_PENDING',
        message:
          'This person has already signed up and is waiting in the approvals queue. Approve them there instead -- their Google account is linked already.',
      });
    }
  }

  /**
   * Refuses a target the caller does not outrank.
   *
   * Separate from {@link assertCanAssign} because the rule is different, not merely a
   * different message: granting a level works at or below your own, while switching an
   * account off works strictly below it. Sharing one helper would quietly make disabling a
   * peer possible the first time somebody simplified the two into one.
   */
  private assertOutranks(actor: RequestUser, target: Role): void {
    if (outranks(actor.role, target)) {
      return;
    }

    throw new ForbiddenException({
      code: 'INSUFFICIENT_PERMISSIONS',
      message:
        target === actor.role
          ? 'You cannot enable or disable an account at your own access level.'
          : `Your access level cannot enable or disable ${target} accounts.`,
    });
  }

  /**
   * Refuses an access level the caller may not hand out.
   *
   * Deliberately not a guard: a guard sees the route and the caller, but the level being
   * granted lives in the body and the level being replaced lives in the database, so
   * neither is known until the handler has both.
   */
  private assertCanAssign(actor: RequestUser, role: Role): void {
    if (canAssignRole(actor.role, role)) {
      return;
    }

    throw new ForbiddenException({
      code: 'INSUFFICIENT_PERMISSIONS',
      message: `Your access level cannot grant or change ${role} access.`,
    });
  }

  /** Refuses any change that would leave the system with no active administrator. */
  private async assertNotLastAdministrator(
    currentRole: Role,
    losesAdminAccess: boolean,
  ): Promise<void> {
    if (currentRole !== Role.ADMIN || !losesAdminAccess) {
      return;
    }

    if ((await this.users.countByRole(Role.ADMIN)) <= 1) {
      throw new ConflictException('The last active administrator cannot be removed.');
    }
  }
}
