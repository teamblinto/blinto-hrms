import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import {
  type Actor,
  canAddMember,
  canAssignLeads,
  canEditMember,
  canViewMembers,
  employmentLocked,
} from '@repo/domain';
import type { MemberDetail, MemberListItem, PersonRef } from '@repo/types';
import { DataSource, type EntityManager, IsNull, Repository } from 'typeorm';

import { FORBIDDEN, NOT_FOUND } from '../../common/actor';
import { databaseErrorConstraint } from '../../database/database-error';
import { nextEmployeeCode } from '../../database/employee-code';
import {
  DepartmentEntity,
  EmploymentTypeChangeEntity,
  SessionEntity,
  UserEntity,
} from '../../database/entities';
import { AuditService } from '../audit/audit.service';
import { DirectoryService, fullNameOf, personRef, subjectOf } from '../core/directory.service';
import { OrganizationSettingsService } from '../settings/organization-settings.service';
import type { CreateMemberDto, UpdateMemberDto } from './dto/people.dto';
import {
  applyEmployment,
  END_DATE_MESSAGE,
  reportsOf,
  splitFullName,
  trialEndsOnFor,
} from './people.rules';

/** `users.email` UNIQUE (V1 InitialSchema) and `uq_users_email_lower` (T1). */
const EMAIL_CONSTRAINTS = new Set(['UQ_97672ac88f789774dd47f7c8be3', 'uq_users_email_lower']);
/** people.js:97 */
const EMAIL_TAKEN = 'Another team member uses this email.';

const fieldError = (
  field: string,
  message: string,
  code = 'VALIDATION_FAILED',
): BadRequestException =>
  new BadRequestException({ code, message, details: { [field]: [message] } });

/** Team members, member detail, add and edit (SPEC §4.9, §7.13). */
@Injectable()
export class PeopleService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    @InjectRepository(UserEntity) private readonly users: Repository<UserEntity>,
    @InjectRepository(DepartmentEntity) private readonly departments: Repository<DepartmentEntity>,
    @InjectRepository(EmploymentTypeChangeEntity)
    private readonly changes: Repository<EmploymentTypeChangeEntity>,
    private readonly directory: DirectoryService,
    private readonly settings: OrganizationSettingsService,
    private readonly audit: AuditService,
  ) {}

  /** Active members incl. the owner and people who have not joined yet; no system accounts. */
  async list(actor: Actor): Promise<MemberListItem[]> {
    if (!canViewMembers(actor)) {
      throw new ForbiddenException(FORBIDDEN);
    }

    const [members, departments] = await Promise.all([
      this.users.find({
        where: { status: 'ACTIVE', isSystemAccount: false },
        relations: { department: true },
      }),
      this.directory.departmentsById(),
    ]);
    const byId = new Map(members.map((u) => [u.id, u]));

    return members
      .sort((a, b) => fullNameOf(a).localeCompare(fullNameOf(b)))
      .map((u) => {
        const leadId = u.departmentId ? departments.get(u.departmentId)?.leadUserId : null;
        const lead = leadId && leadId !== u.id ? byId.get(leadId) : undefined;

        return {
          ...personRef(u),
          lineManager: lead ? personRef(lead) : null,
          canEdit: canEditMember(actor, subjectOf(u)),
        };
      });
  }

  /** `reportPeople` (attendance.js:94): pickers on My Leave and Team attendance. */
  async reports(actor: Actor): Promise<PersonRef[]> {
    const staff = await this.directory.activeStaff(await this.settings.today());

    return reportsOf(actor, staff).map(personRef);
  }

  async detail(actor: Actor, id: string): Promise<MemberDetail> {
    if (!canViewMembers(actor)) {
      throw new ForbiddenException(FORBIDDEN);
    }

    return this.detailOf(actor, await this.findMember(id));
  }

  /** Role EMPLOYEE, ACTIVE, a new BLT code and no password (Google or `set-password`). */
  async create(actor: Actor, dto: CreateMemberDto): Promise<MemberDetail> {
    if (!canAddMember(actor)) {
      throw new ForbiddenException(FORBIDDEN);
    }

    const trialEndsOn = trialEndsOnFor(dto.employmentType, dto.trialEndsOn, dto.joinedOn);

    if (trialEndsOn !== null && trialEndsOn <= dto.joinedOn) {
      throw fieldError('trialEndsOn', END_DATE_MESSAGE);
    }

    const id = await this.write(async (manager) => {
      await this.assertDepartment(manager, dto.departmentId);
      await this.assertEmailFree(manager, dto.email, null);

      const repository = manager.getRepository(UserEntity);
      const user = await repository.save(
        repository.create({
          employeeCode: await nextEmployeeCode(manager),
          email: dto.email,
          ...splitFullName(dto.fullName),
          phone: dto.phone ?? null,
          jobTitle: dto.jobTitle,
          departmentId: dto.departmentId,
          role: 'EMPLOYEE',
          status: 'ACTIVE',
          isSystemAccount: false,
          employmentType: dto.employmentType,
          employmentTypeSince: dto.joinedOn,
          trialEndsOn,
          joinedOn: dto.joinedOn,
          passwordHash: null,
          mustChangePassword: false,
        }),
      );

      await this.audit.record(
        {
          actorUserId: actor.id,
          action: 'MEMBER_CREATED',
          entityType: 'user',
          entityId: user.id,
          newValues: { ...snapshot(user), employeeCode: user.employeeCode },
        },
        manager,
      );

      return user.id;
    });

    return this.detail(actor, id);
  }

  /** `canEditMember`; employment fields apply only when not `employmentLocked` (self, owner). */
  async update(actor: Actor, id: string, dto: UpdateMemberDto): Promise<MemberDetail> {
    if (!canViewMembers(actor)) {
      throw new ForbiddenException(FORBIDDEN);
    }

    const today = await this.settings.today();

    await this.write(async (manager) => {
      const repository = manager.getRepository(UserEntity);
      const user = await repository.findOne({
        where: { id, status: 'ACTIVE', isSystemAccount: false },
        lock: { mode: 'pessimistic_write' },
      });

      if (!user) {
        throw new NotFoundException(NOT_FOUND);
      }

      const subject = subjectOf(user);

      if (!canEditMember(actor, subject)) {
        throw new ForbiddenException(FORBIDDEN);
      }

      const led = await manager
        .getRepository(DepartmentEntity)
        .findOne({ where: { leadUserId: user.id } });

      if (dto.departmentId !== user.departmentId) {
        if (led) {
          const who = canAssignLeads(actor) ? 'Assign' : 'Admin or the Owner must assign';
          throw fieldError(
            'departmentId',
            `Leads ${led.name}. ${who} a new lead before changing the department.`,
            'DEPARTMENT_LEAD',
          );
        }
        await this.assertDepartment(manager, dto.departmentId);
      }

      const emailChanged = dto.email !== user.email.toLowerCase();
      if (emailChanged) {
        await this.assertEmailFree(manager, dto.email, user.id);
      }

      const before = snapshot(user);
      // ENGINEERING H1: a new address never inherits the old Google link, and when someone
      // else changes it, the member's sessions end.
      const unlinked = emailChanged && user.googleSub !== null;
      if (emailChanged) user.googleSub = null;
      const revoked =
        emailChanged && actor.id !== user.id
          ? ((
              await manager
                .getRepository(SessionEntity)
                .update({ userId: user.id, revokedAt: IsNull() }, { revokedAt: new Date() })
            ).affected ?? 0)
          : 0;
      Object.assign(user, {
        ...splitFullName(dto.fullName),
        email: dto.email,
        phone: dto.phone ?? null,
        jobTitle: dto.jobTitle,
        departmentId: dto.departmentId,
      });

      const result = employmentLocked(actor, subject)
        ? null
        : applyEmployment(
            user,
            {
              employmentType: dto.employmentType ?? user.employmentType,
              joinedOn: dto.joinedOn ?? user.joinedOn,
              trialEndsOn: dto.trialEndsOn,
            },
            today,
          );

      if (result?.error) {
        throw fieldError('trialEndsOn', result.error);
      }

      if (result && led && result.state.employmentType !== 'FULL_TIME') {
        throw fieldError(
          'employmentType',
          `Leads ${led.name}. A department lead must be full time.`,
          'DEPARTMENT_LEAD',
        );
      }

      if (result) {
        Object.assign(user, result.state);
      }

      await repository.save(user);
      const after = snapshot(user);
      const changed = diff(before, after);

      if (result?.change) {
        await manager
          .getRepository(EmploymentTypeChangeEntity)
          .insert({ userId: user.id, changedById: actor.id, ...result.change });
        await this.audit.record(
          {
            actorUserId: actor.id,
            action: 'EMPLOYMENT_CHANGED',
            entityType: 'user',
            entityId: user.id,
            oldValues: {
              employmentType: result.change.fromType,
              since: result.change.previousSince,
            },
            newValues: { employmentType: result.change.toType, since: result.change.effectiveOn },
          },
          manager,
        );
      }

      if (changed) {
        await this.audit.record(
          {
            actorUserId: actor.id,
            action: 'MEMBER_UPDATED',
            entityType: 'user',
            entityId: user.id,
            oldValues: changed.old,
            newValues: {
              ...changed.new,
              ...(emailChanged ? { googleUnlinked: unlinked, sessionsRevoked: revoked } : {}),
            },
          },
          manager,
        );
      }
    });

    return this.detail(actor, id);
  }

  private async findMember(id: string): Promise<UserEntity> {
    const user = await this.directory.findActive(id);

    if (!user) {
      throw new NotFoundException(NOT_FOUND);
    }

    return user;
  }

  private async detailOf(actor: Actor, user: UserEntity): Promise<MemberDetail> {
    const subject = subjectOf(user);
    const [lead, led, last] = await Promise.all([
      this.directory.leadOfUser(user),
      this.directory.departmentLedBy(user.id),
      this.changes.findOne({
        where: { userId: user.id },
        order: { effectiveOn: 'DESC', changedAt: 'DESC' },
      }),
    ]);
    const changedBy = last?.changedById
      ? (await this.directory.usersById([last.changedById])).get(last.changedById)
      : undefined;

    return {
      ...personRef(user),
      email: user.email,
      phone: user.phone,
      employmentTypeSince: user.employmentTypeSince,
      lineManager: lead ? personRef(lead) : null,
      isLead: led !== null,
      lastEmploymentChange: last
        ? {
            fromType: last.fromType,
            toType: last.toType,
            changedByName: changedBy ? fullNameOf(changedBy) : 'System',
            effectiveOn: last.effectiveOn,
          }
        : null,
      canEdit: canEditMember(actor, subject),
      employmentLocked: employmentLocked(actor, subject),
    };
  }

  private async assertDepartment(manager: EntityManager, departmentId: string): Promise<void> {
    const exists = await manager
      .getRepository(DepartmentEntity)
      .exists({ where: { id: departmentId, isActive: true } });

    if (!exists) {
      throw fieldError('departmentId', 'This field is required.');
    }
  }

  /** Case-insensitive across every user, suspended and system accounts included. */
  private async assertEmailFree(
    manager: EntityManager,
    email: string,
    exceptId: string | null,
  ): Promise<void> {
    const taken = await manager
      .getRepository(UserEntity)
      .createQueryBuilder('u')
      .where('lower(u.email) = :email', { email })
      .andWhere('u.id IS DISTINCT FROM :exceptId', { exceptId })
      .getExists();

    if (taken) {
      throw emailTaken();
    }
  }

  /** A transaction; a racing duplicate email (unique index) becomes the same 409. */
  private async write<T>(fn: (manager: EntityManager) => Promise<T>): Promise<T> {
    try {
      return await this.dataSource.transaction(fn);
    } catch (error) {
      if (EMAIL_CONSTRAINTS.has(databaseErrorConstraint(error) ?? '')) {
        throw emailTaken();
      }
      throw error;
    }
  }
}

const emailTaken = (): ConflictException =>
  new ConflictException({
    code: 'EMAIL_TAKEN',
    message: EMAIL_TAKEN,
    details: { email: [EMAIL_TAKEN] },
  });

/** The editable fields, for audit old/new values. */
function snapshot(user: UserEntity): Record<string, unknown> {
  return {
    fullName: fullNameOf(user),
    email: user.email,
    phone: user.phone,
    jobTitle: user.jobTitle,
    departmentId: user.departmentId,
    employmentType: user.employmentType,
    employmentTypeSince: user.employmentTypeSince,
    joinedOn: user.joinedOn,
    trialEndsOn: user.trialEndsOn,
  };
}

function diff(
  before: Record<string, unknown>,
  after: Record<string, unknown>,
): { old: Record<string, unknown>; new: Record<string, unknown> } | null {
  const keys = Object.keys(after).filter((k) => before[k] !== after[k]);

  return keys.length === 0
    ? null
    : {
        old: Object.fromEntries(keys.map((k) => [k, before[k]])),
        new: Object.fromEntries(keys.map((k) => [k, after[k]])),
      };
}
