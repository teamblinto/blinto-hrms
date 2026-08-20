import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { InjectRepository } from '@nestjs/typeorm';
import type { Holiday, LeaveType, NamedOption } from '@repo/types';
import { Between, DataSource, Repository } from 'typeorm';

import { databaseErrorCode, PostgresErrorCode } from '../../database/database-error';
import {
  AttendancePolicyEntity,
  AttendancePolicyVersionEntity,
  DepartmentEntity,
  DesignationEntity,
  HolidayEntity,
  LeaveTypeEntity,
} from '../../database/entities';
import { AuditAction, AuditService } from '../audit/audit.service';
import { NotificationEvent } from '../notifications/notification-events';

export interface AttendancePolicyInput {
  workStartTime: string;
  workEndTime: string;
  onTimeUntil: string;
  bufferUntil: string;
  workingDays: number[];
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
    @InjectRepository(HolidayEntity)
    private readonly holidays: Repository<HolidayEntity>,
    @InjectRepository(AttendancePolicyEntity)
    private readonly policies: Repository<AttendancePolicyEntity>,
    @InjectRepository(AttendancePolicyVersionEntity)
    private readonly policyVersions: Repository<AttendancePolicyVersionEntity>,
    private readonly audit: AuditService,
    private readonly events: EventEmitter2,
    private readonly dataSource: DataSource,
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

  /** The attendance rules currently in force. */
  async currentPolicy(): Promise<AttendancePolicyVersionEntity | null> {
    const policy = await this.policies.findOne({ where: { isDefault: true, isActive: true } });

    if (!policy) {
      return null;
    }

    return this.policyVersions.findOne({
      where: { policyId: policy.id },
      order: { version: 'DESC' },
    });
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

    return this.dataSource.transaction(async (manager) => {
      const versions = manager.getRepository(AttendancePolicyVersionEntity);
      const latest = await versions.findOne({
        where: { policyId: policy.id },
        order: { version: 'DESC' },
      });

      if (latest && input.effectiveFrom <= latest.effectiveFrom) {
        throw new ConflictException(
          `A new policy must start after the current one, which began on ${latest.effectiveFrom}.`,
        );
      }

      if (latest) {
        await versions.update({ id: latest.id }, { effectiveTo: input.effectiveFrom });
      }

      const created = await versions.save(
        versions.create({
          policyId: policy.id,
          version: (latest?.version ?? 0) + 1,
          effectiveFrom: input.effectiveFrom,
          effectiveTo: null,
          workStartTime: input.workStartTime,
          workEndTime: input.workEndTime,
          onTimeUntil: input.onTimeUntil,
          bufferUntil: input.bufferUntil,
          workingDays: input.workingDays,
        }),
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

function toNamedOption(row: DepartmentEntity | DesignationEntity): NamedOption {
  return { id: row.id, name: row.name, isActive: row.isActive };
}

function toLeaveType(row: LeaveTypeEntity): LeaveType {
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    description: row.description,
    isPaid: row.isPaid,
    defaultDays: Number(row.defaultDays),
    requiresAttachment: row.requiresAttachment,
    color: row.color,
    displayOrder: row.displayOrder,
    isActive: row.isActive,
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
