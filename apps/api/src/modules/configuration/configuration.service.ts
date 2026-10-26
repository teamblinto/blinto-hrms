import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { InjectRepository } from '@nestjs/typeorm';
import type {
  AttendancePolicy,
  AttendancePolicyRules,
  EmployeeType,
  Holiday,
  LeaveType,
  NamedOption,
  PolicyBreakInput,
} from '@repo/types';
import { Between, DataSource, IsNull, LessThanOrEqual, MoreThan, Or, Repository } from 'typeorm';

import { databaseErrorCode, PostgresErrorCode } from '../../database/database-error';
import {
  AttendancePolicyBreakEntity,
  AttendancePolicyEntity,
  AttendancePolicyVersionEntity,
  DepartmentEntity,
  DesignationEntity,
  EmployeeTypeEntity,
  HolidayEntity,
  LeaveTypeEntity,
} from '../../database/entities';
import { businessDate } from '../../common/time/business-date';
import { AuditAction, AuditService } from '../audit/audit.service';
import { NotificationEvent } from '../notifications/notification-events';
import { OrganizationSettingsService } from '../settings/organization-settings.service';

export interface AttendancePolicyInput {
  workStartTime: string;
  workEndTime: string;
  onTimeUntil: string;
  bufferUntil: string;
  workingDays: number[];
  /**
   * The complete break schedule, not a set of changes.
   *
   * Sent whole because a policy change writes a new version rather than editing one: there is
   * no existing row to patch, and a partial list would silently drop the breaks it omitted.
   */
  breaks: PolicyBreakInput[];
  effectiveFrom: string;
}

/**
 * The configurable business data: departments, designations, leave types, holidays, and
 * the attendance policy.
 *
 * Nothing here is ever deleted. Master data is deactivated instead, because attendance
 * records, leave requests, and balances all reference these rows and removing one would
 * change what a historical record means.
 */
@Injectable()
export class ConfigurationService {
  constructor(
    @InjectRepository(DepartmentEntity)
    private readonly departments: Repository<DepartmentEntity>,
    @InjectRepository(DesignationEntity)
    private readonly designations: Repository<DesignationEntity>,
    @InjectRepository(LeaveTypeEntity)
    private readonly leaveTypes: Repository<LeaveTypeEntity>,
    @InjectRepository(EmployeeTypeEntity)
    private readonly employeeTypes: Repository<EmployeeTypeEntity>,
    @InjectRepository(HolidayEntity)
    private readonly holidays: Repository<HolidayEntity>,
    @InjectRepository(AttendancePolicyEntity)
    private readonly policies: Repository<AttendancePolicyEntity>,
    @InjectRepository(AttendancePolicyVersionEntity)
    private readonly policyVersions: Repository<AttendancePolicyVersionEntity>,
    private readonly audit: AuditService,
    private readonly events: EventEmitter2,
    private readonly dataSource: DataSource,
    // For one question, and the only one that matters here: what today's date is where the
    // organisation is. "In force now" cannot be answered in the server's timezone.
    private readonly settings: OrganizationSettingsService,
  ) {}

  async listDepartments(includeInactive = false): Promise<NamedOption[]> {
    const rows = await this.departments.find({
      where: includeInactive ? {} : { isActive: true },
      order: { name: 'ASC' },
    });

    return rows.map(toNamedOption);
  }

  async createDepartment(name: string, description: string | null): Promise<NamedOption> {
    return toNamedOption(
      await this.saveUnique(this.departments, { name, description }, 'A department'),
    );
  }

  async updateDepartment(id: string, changes: Partial<DepartmentEntity>): Promise<NamedOption> {
    await this.departments.update({ id }, changes);

    return toNamedOption(await this.getOrFail(this.departments, id, 'Department'));
  }

  async listDesignations(includeInactive = false): Promise<NamedOption[]> {
    const rows = await this.designations.find({
      where: includeInactive ? {} : { isActive: true },
      order: { displayOrder: 'ASC', name: 'ASC' },
    });

    return rows.map(toNamedOption);
  }

  async createDesignation(name: string): Promise<NamedOption> {
    return toNamedOption(await this.saveUnique(this.designations, { name }, 'A designation'));
  }

  async updateDesignation(id: string, changes: Partial<DesignationEntity>): Promise<NamedOption> {
    await this.designations.update({ id }, changes);

    return toNamedOption(await this.getOrFail(this.designations, id, 'Designation'));
  }

  /**
   * The kinds of employment on offer.
   *
   * Read-only for now, and seeded rather than managed: the five an organisation starts with
   * cover the cases, and the table exists so a sixth needs no migration when one is wanted.
   */
  async listEmployeeTypes(includeInactive = false): Promise<EmployeeType[]> {
    const rows = await this.employeeTypes.find({
      where: includeInactive ? {} : { isActive: true },
      order: { displayOrder: 'ASC', name: 'ASC' },
    });

    return rows.map(toEmployeeType);
  }

  async listLeaveTypes(includeInactive = false): Promise<LeaveType[]> {
    const rows = await this.leaveTypes.find({
      where: includeInactive ? {} : { isActive: true },
      order: { displayOrder: 'ASC', name: 'ASC' },
    });

    return rows.map(toLeaveType);
  }

  async createLeaveType(
    input: Partial<LeaveTypeEntity> & { code: string; name: string },
    actorUserId: string,
  ): Promise<LeaveType> {
    const saved = await this.saveUnique(this.leaveTypes, input, 'A leave type');
    await this.audit.record({
      actorUserId,
      action: AuditAction.LEAVE_TYPE_CREATED,
      entityType: 'leave_type',
      entityId: saved.id,
      newValues: { code: saved.code, name: saved.name },
    });

    return toLeaveType(saved);
  }

  async updateLeaveType(
    id: string,
    changes: Partial<LeaveTypeEntity>,
    actorUserId: string,
  ): Promise<LeaveType> {
    const before = await this.getOrFail(this.leaveTypes, id, 'Leave type');
    await this.leaveTypes.update({ id }, changes);
    await this.audit.record({
      actorUserId,
      action: AuditAction.LEAVE_TYPE_UPDATED,
      entityType: 'leave_type',
      entityId: id,
      oldValues: { name: before.name, isActive: before.isActive },
      newValues: changes,
    });

    return toLeaveType(await this.getOrFail(this.leaveTypes, id, 'Leave type'));
  }

  /** Holidays for a calendar year, or all of them when no year is given. */
  async listHolidays(year?: number, includeInactive = false): Promise<Holiday[]> {
    const rows = await this.holidays.find({
      where: {
        ...(includeInactive ? {} : { isActive: true }),
        ...(year ? { holidayDate: Between(`${String(year)}-01-01`, `${String(year)}-12-31`) } : {}),
      },
      order: { holidayDate: 'ASC' },
    });

    return rows.map(toHoliday);
  }

  async createHoliday(
    input: { name: string; holidayDate: string; description?: string | null },
    actorUserId: string,
  ): Promise<Holiday> {
    const saved = await this.holidays.save(
      this.holidays.create({ ...input, createdById: actorUserId }),
    );
    await this.audit.record({
      actorUserId,
      action: AuditAction.HOLIDAY_CREATED,
      entityType: 'holiday',
      entityId: saved.id,
      newValues: { name: saved.name, holidayDate: saved.holidayDate },
    });

    // Everyone: a holiday changes how every leave range is counted, not just the calendar.
    this.events.emit(NotificationEvent.HOLIDAY_DECLARED, {
      holidayId: saved.id,
      name: saved.name,
      holidayDate: saved.holidayDate,
      actorUserId,
    });

    return toHoliday(saved);
  }

  async updateHoliday(
    id: string,
    changes: Partial<HolidayEntity>,
    actorUserId: string,
  ): Promise<Holiday> {
    const before = await this.getOrFail(this.holidays, id, 'Holiday');
    await this.holidays.update({ id }, changes);
    await this.audit.record({
      actorUserId,
      action: AuditAction.HOLIDAY_UPDATED,
      entityType: 'holiday',
      entityId: id,
      oldValues: { name: before.name, holidayDate: before.holidayDate, isActive: before.isActive },
      newValues: changes,
    });

    return toHoliday(await this.getOrFail(this.holidays, id, 'Holiday'));
  }

  /**
   * The attendance rules in force **today**, breaks included.
   *
   * Today's date, not the highest version number, and that is the whole point of this
   * method. A change is saved as a version that starts on a chosen date, usually a future
   * one, so the newest row is normally a day that has not arrived yet. Returning it made
   * this the only part of the product that disagreed with the policy everything else reads:
   * Settings showed a shift ending at 5pm while lateness was judged, and shift reminders
   * were sent, against the 4:45pm version that was actually in force -- so the reminder
   * arrived fifteen minutes "early" and nothing on the screen could explain why.
   *
   * The predicate is the same one `UsersService.resolvePolicyVersion` applies per employee
   * per date: `effectiveFrom <= date < effectiveTo`. Two readings of "which rules apply" is
   * exactly what produced the disagreement, so there is one shape of it.
   */
  async currentPolicy(): Promise<AttendancePolicyVersionEntity | null> {
    const policy = await this.policies.findOne({ where: { isDefault: true, isActive: true } });

    if (!policy) {
      return null;
    }

    const today = await this.today();

    return this.policyVersions.findOne({
      where: {
        policyId: policy.id,
        effectiveFrom: LessThanOrEqual(today),
        effectiveTo: Or(IsNull(), MoreThan(today)) as never,
      },
      relations: { breaks: true, policy: true },
      order: { effectiveFrom: 'DESC', version: 'DESC', breaks: { startTime: 'ASC' } },
    });
  }

  /**
   * A change that has been saved but has not started yet, if there is one.
   *
   * Published alongside the rules in force because the two together are the honest answer.
   * Showing only what is in force would make a change somebody saved this morning look lost;
   * showing only the newest version is what caused the confusion this pair replaces.
   */
  async scheduledPolicy(): Promise<AttendancePolicyVersionEntity | null> {
    const policy = await this.policies.findOne({ where: { isDefault: true, isActive: true } });

    if (!policy) {
      return null;
    }

    return this.policyVersions.findOne({
      where: { policyId: policy.id, effectiveFrom: MoreThan(await this.today()) },
      relations: { breaks: true, policy: true },
      // The soonest, so a run of future versions cannot hide the one arriving next.
      order: { effectiveFrom: 'ASC', version: 'ASC', breaks: { startTime: 'ASC' } },
    });
  }

  /** Today where the organisation is, which is what "in force" is measured against. */
  private async today(): Promise<string> {
    return businessDate((await this.settings.get()).timezone);
  }

  /**
   * Changes the attendance rules by writing a new version and closing the previous one.
   *
   * Never an update in place: attendance records point at the version they were judged
   * against, so editing one would retroactively reclassify days that were already
   * settled.
   */
  async updatePolicy(
    input: AttendancePolicyInput,
    actorUserId: string,
  ): Promise<AttendancePolicyVersionEntity> {
    const policy = await this.policies.findOne({ where: { isDefault: true, isActive: true } });

    if (!policy) {
      throw new NotFoundException('No default attendance policy exists. Run the database seed.');
    }

    assertCoherentDay(input);

    const today = await this.today();

    return this.dataSource.transaction(async (manager) => {
      const versions = manager.getRepository(AttendancePolicyVersionEntity);
      const latest = await versions.findOne({
        where: { policyId: policy.id },
        order: { version: 'DESC' },
      });

      const plan = planPolicyChange(latest, input.effectiveFrom, today);
      const breaks = manager.getRepository(AttendancePolicyBreakEntity);

      const rules = {
        effectiveFrom: input.effectiveFrom,
        workStartTime: input.workStartTime,
        workEndTime: input.workEndTime,
        onTimeUntil: input.onTimeUntil,
        bufferUntil: input.bufferUntil,
        workingDays: input.workingDays,
      };

      let created: AttendancePolicyVersionEntity;

      if (plan.mode === 'REPLACE_PENDING' && latest) {
        /*
         * The pending version is rewritten rather than stacked on top of.
         *
         * Nothing has been judged against a version that has not started, so there is no
         * history to protect -- and the alternative was a trap: the rule below refuses a
         * date that is not after the latest version's, so somebody who scheduled the wrong
         * shift for tomorrow could not correct it for tomorrow. They would have had to wait
         * for their own mistake to take effect.
         */
        await versions.update({ id: latest.id }, { ...rules, effectiveTo: null });
        await breaks.delete({ policyVersionId: latest.id });

        // The version it supersedes ends where it now begins, which moves with it.
        await versions.update(
          { policyId: policy.id, effectiveTo: latest.effectiveFrom },
          { effectiveTo: input.effectiveFrom },
        );

        created = await versions.findOneOrFail({ where: { id: latest.id } });
      } else {
        if (latest) {
          await versions.update({ id: latest.id }, { effectiveTo: input.effectiveFrom });
        }

        created = await versions.save(
          versions.create({
            policyId: policy.id,
            version: plan.version,
            ...rules,
            effectiveTo: null,
          }),
        );
      }

      // Breaks are written against the new version, never moved from the old one: the closed
      // version has to keep the schedule its own attendance records were measured against.
      created.breaks = await breaks.save(
        input.breaks.map((item, index) =>
          breaks.create({
            policyVersionId: created.id,
            name: item.name,
            startTime: item.startTime,
            endTime: item.endTime,
            displayOrder: index,
          }),
        ),
      );

      await this.audit.record(
        {
          actorUserId,
          action: AuditAction.ATTENDANCE_POLICY_UPDATED,
          entityType: 'attendance_policy_version',
          entityId: created.id,
          oldValues: latest ? { version: latest.version, onTimeUntil: latest.onTimeUntil } : null,
          newValues: { version: created.version, onTimeUntil: created.onTimeUntil },
        },
        manager,
      );

      // Attached so the caller can name the policy without a second query.
      created.policy = policy;

      return created;
    });
  }

  private async saveUnique<TEntity extends object>(
    repository: Repository<TEntity>,
    input: Partial<TEntity>,
    label: string,
  ): Promise<TEntity> {
    try {
      return await repository.save(repository.create(input as TEntity));
    } catch (error) {
      if (databaseErrorCode(error) === PostgresErrorCode.UNIQUE_VIOLATION) {
        throw new ConflictException(`${label} with that name already exists.`);
      }

      throw error;
    }
  }

  private async getOrFail<TEntity extends { id: string }>(
    repository: Repository<TEntity>,
    id: string,
    label: string,
  ): Promise<TEntity> {
    const row = await repository.findOne({ where: { id } as never });

    if (!row) {
      throw new NotFoundException(`${label} not found.`);
    }

    return row;
  }
}

/**
 * Rejects a shift whose times contradict each other.
 *
 * Each field is individually a valid clock time, so nothing above this catches a grace period
 * that ends before the shift starts or a lunch break scheduled after everyone has gone home.
 * These are cheap to get wrong in a form and expensive to notice later: the classification of
 * every future day depends on the ordering, and a policy version is immutable once records
 * point at it, so a bad one has to be superseded rather than corrected.
 *
 * Times compare as strings, which works for `HH:MM:SS` because it sorts lexicographically --
 * but only once every component is two digits. `'9:00' < '10:00'` is false as text, so each
 * part is padded individually rather than the string being padded by length. Relying on the
 * DTO's two-digit regex instead would make this guard silently wrong for any future caller
 * that does not go through the controller.
 */
/** Whether a change writes a new version or rewrites one that has not started yet. */
export type PolicyChangeMode = 'NEW_VERSION' | 'REPLACE_PENDING';

export interface PolicyChangePlan {
  mode: PolicyChangeMode;
  /** The version number the rules take. A replacement keeps the one it already had. */
  version: number;
}

/**
 * Decides what saving a policy change should do, and refuses the cases that cannot mean
 * anything.
 *
 * Pure, and separate from the writing, because the three outcomes are a judgement rather
 * than a query:
 *
 * - **A date in the past is refused.** Attendance for those days has already been classified
 *   against the version in force at the time, and every record points at it, so a change
 *   dated backwards would not reclassify anything -- it would simply not do what whoever
 *   typed it believed it did.
 * - **A version that has not started yet is rewritten.** Nothing has been judged against it,
 *   so there is no history to protect, and refusing would leave somebody unable to correct a
 *   shift they had scheduled for tomorrow until tomorrow arrived.
 * - **Anything else appends a version** and closes the one in force, which is the ordinary
 *   case: today's rules stay attached to today's records for ever.
 *
 * Today is passed in rather than read, so the decision is testable and so there is one place
 * that decided what "today" means -- the organisation's timezone, not the server's.
 */
export function planPolicyChange(
  latest: { version: number; effectiveFrom: string } | null,
  effectiveFrom: string,
  today: string,
): PolicyChangePlan {
  if (effectiveFrom < today) {
    throw new ConflictException(
      `A change cannot start in the past. Choose ${today} or a later date; days already recorded keep the rules they were judged against.`,
    );
  }

  if (!latest) {
    return { mode: 'NEW_VERSION', version: 1 };
  }

  if (latest.effectiveFrom > today) {
    return { mode: 'REPLACE_PENDING', version: latest.version };
  }

  if (effectiveFrom <= latest.effectiveFrom) {
    throw new ConflictException(
      `A new policy must start after the current one, which began on ${latest.effectiveFrom}.`,
    );
  }

  return { mode: 'NEW_VERSION', version: latest.version + 1 };
}

export function assertCoherentDay(input: AttendancePolicyInput): void {
  const at = (time: string): string => {
    const [hours = '0', minutes = '0', seconds = '0'] = time.split(':');

    return [hours, minutes, seconds].map((part) => part.padStart(2, '0')).join(':');
  };

  if (at(input.workEndTime) <= at(input.workStartTime)) {
    throw new BadRequestException('The shift must end after it starts.');
  }

  if (at(input.onTimeUntil) < at(input.workStartTime)) {
    throw new BadRequestException('On-time arrival cannot end before the shift starts.');
  }

  if (at(input.bufferUntil) < at(input.onTimeUntil)) {
    throw new BadRequestException(
      'The grace period must end at or after the on-time cutoff, since it is what follows it.',
    );
  }

  if (at(input.bufferUntil) >= at(input.workEndTime)) {
    throw new BadRequestException(
      'The grace period must end before the shift does, otherwise nobody can be late.',
    );
  }

  for (const item of input.breaks) {
    if (at(item.endTime) <= at(item.startTime)) {
      throw new BadRequestException(`${item.name} must end after it starts.`);
    }

    if (at(item.startTime) < at(input.workStartTime) || at(item.endTime) > at(input.workEndTime)) {
      throw new BadRequestException(`${item.name} falls outside the working day.`);
    }
  }

  // Overlapping slots are deliberately allowed. They look like a mistake but often are not:
  // a prayer break inside the lunch hour is an ordinary arrangement, and so is a handover
  // that spans the end of a shorter slot. Slots describe the shape of the day rather than
  // driving any calculation, so rejecting an overlap would be this screen telling HR that
  // the schedule they actually run is invalid.
}

/**
 * A policy version as the API returns it.
 *
 * Lives here rather than in the controller because both the read and the write return the
 * same shape, and two hand-written copies of it drift.
 */
export function toAttendancePolicy(
  version: AttendancePolicyVersionEntity,
  scheduled: AttendancePolicyVersionEntity | null = null,
): AttendancePolicy {
  return {
    scheduled: scheduled ? toAttendancePolicyRules(scheduled) : null,
    ...toAttendancePolicyRules(version),
  };
}

/** One version's rules, which both the current and the scheduled shape are made of. */
export function toAttendancePolicyRules(
  version: AttendancePolicyVersionEntity,
): AttendancePolicyRules {
  return {
    id: version.id,
    // The relation is loaded by both callers; the fallback is for a caller that forgets.
    name: version.policy?.name ?? 'Standard Shift',
    workStartTime: version.workStartTime,
    workEndTime: version.workEndTime,
    onTimeUntil: version.onTimeUntil,
    bufferUntil: version.bufferUntil,
    workingDays: version.workingDays,
    breaks: [...(version.breaks ?? [])]
      .sort((a, b) => a.startTime.localeCompare(b.startTime))
      .map((item) => ({
        id: item.id,
        name: item.name,
        startTime: item.startTime,
        endTime: item.endTime,
      })),
    effectiveFrom: version.effectiveFrom,
    version: version.version,
  };
}

function toNamedOption(row: DepartmentEntity | DesignationEntity): NamedOption {
  return { id: row.id, name: row.name, isActive: row.isActive };
}

function toEmployeeType(row: EmployeeTypeEntity): EmployeeType {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    annualLeaveEligible: row.annualLeaveEligible,
    eligibleAfterPeriod: row.eligibleAfterPeriod,
    requiresDuration: row.requiresDuration,
    displayOrder: row.displayOrder,
    isActive: row.isActive,
  };
}

/** Exported so the leave module can present the same shape without a second mapper. */
export function toLeaveType(row: LeaveTypeEntity): LeaveType {
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    description: row.description,
    isPaid: row.isPaid,
    defaultDays: Number(row.defaultDays),
    // Null stays null: it means "this type makes no distinction", which a zero would not.
    probationDefaultDays:
      row.probationDefaultDays === null ? null : Number(row.probationDefaultDays),
    requiresAttachment: row.requiresAttachment,
    color: row.color,
    displayOrder: row.displayOrder,
    isActive: row.isActive,
    accrualWorkingDays: row.accrualWorkingDays,
    autoApproval: row.autoApproval,
    policyTiers: row.policyTiers ?? [],
    requiresHandover: row.requiresHandover,
    monthlyLimitDays: row.monthlyLimitDays === null ? null : Number(row.monthlyLimitDays),
    halfDayFundingOrder: row.halfDayFundingOrder,
  };
}

function toHoliday(row: HolidayEntity): Holiday {
  return {
    id: row.id,
    name: row.name,
    holidayDate: row.holidayDate,
    description: row.description,
    isActive: row.isActive,
  };
}
