import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, type EntityManager } from 'typeorm';

import { AuditLogEntity } from '../../database/entities';

/** V2 audit actions (SPEC §5.4). `audit_logs.action` is varchar(60). */
export const AUDIT_ACTIONS = [
  'LOGIN_SUCCEEDED',
  'LOGIN_FAILED',
  'PASSWORD_CHANGED',
  'PASSWORD_RESET_BY_SCRIPT',
  'MEMBER_CREATED',
  'MEMBER_UPDATED',
  'EMPLOYMENT_CHANGED',
  'PROFILE_UPDATED',
  'AVATAR_CHANGED',
  'DEPARTMENT_LEAD_CHANGED',
  'ROLE_CHANGED_BY_SCRIPT',
  'MEMBER_SUSPENDED_BY_SCRIPT',
  'MEMBER_RESTORED_BY_SCRIPT',
  'CLOCKED_IN',
  'CLOCKED_OUT',
  'CORRECTION_REQUESTED',
  'CORRECTION_APPROVED',
  'CORRECTION_REJECTED',
  'ATTENDANCE_EXCEPTION_MARKED',
  'OFFICE_TIME_SAVED',
  'OFFICE_TIME_CHANGE_REMOVED',
  'AWARDS_CLOSED',
  'LEAVE_DRAFT_SAVED',
  'LEAVE_DRAFT_DISCARDED',
  'LEAVE_SUBMITTED',
  'LEAVE_AUTO_APPROVED',
  'LEAVE_MANAGER_APPROVED',
  'LEAVE_MANAGER_REJECTED',
  'LEAVE_APPROVED',
  'LEAVE_REJECTED',
  'LEAVE_WITHDRAWN',
  'LEAVE_REVIEW_REQUESTED',
  'LEAVE_REVIEW_KEPT',
  'LEAVE_REOPENED',
  'LEAVE_EXCUSED',
  'LEAVE_RULES_SAVED',
  'ATTENDANCE_WARNING_ISSUED',
  'ATTENDANCE_WARNING_ANSWERED',
  'ATTENDANCE_WARNING_CONFIRMED',
  'ATTENDANCE_WARNING_WITHDRAWN',
  'ANNOUNCEMENT_POSTED',
  'ANNOUNCEMENT_DELETED',
  'INFORMATION_SAVED',
  'INFORMATION_APPROVED',
  'INFORMATION_ASKED_AGAIN',
  'INFORMATION_REMINDED',
  'ONBOARDING_TASK_ADDED',
  'ONBOARDING_TASK_UPDATED',
  'ONBOARDING_TASK_REMOVED',
  'ONBOARDING_TASK_DONE',
  'ONBOARDING_TASK_REOPENED',
  'ONBOARDING_HR_LIST_CHANGED',
  'ONBOARDING_TEMPLATE_SAVED',
  'ONBOARDING_TEMPLATE_DELETED',
  'HR_CHECKLIST_SAVED',
  'HR_CHECKLIST_DELETED',
  'MEMBER_OFFBOARDING_SET',
  'MEMBER_OFFBOARDED',
  'MEMBER_OFFBOARDING_UNDONE',
  'ROLE_CHANGED',
  'DEPARTMENT_ADDED',
  'DEPARTMENT_MEMBERS_CHANGED',
  'EVENT_DELETED',
  'LEAVE_CATEGORY_ADDED',
  'LEAVE_CATEGORY_UPDATED',
  'LEAVE_CATEGORY_PEOPLE_CHANGED',
  'LEAVE_BALANCE_ADJUSTED',
  'LEAVE_BALANCE_CHANGE_REMOVED',
  'LEAVE_CHANGE_SCHEDULED',
  'LEAVE_SCHEDULED_CHANGE_REMOVED',
  'LEAVE_SCHEDULED_CHANGE_APPLIED',
  'LEAVE_ROLLOVER',
  'EVENT_CREATED',
  'EVENT_UPDATED',
  'HOLIDAYS_LOADED_BY_SCRIPT',
  // Not in SPEC §5.4; HR's holiday editor and the recalculation it triggers.
  'HOLIDAY_ADDED',
  'HOLIDAY_UPDATED',
  'HOLIDAY_REMOVED',
  'AWARDS_RECOMPUTED',
  'FILE_UPLOADED',
  'V2_CUTOVER',
  // Not in SPEC §5.4; added so script-managed API keys leave a trail.
  'API_KEY_CREATED_BY_SCRIPT',
  'API_KEY_REVOKED_BY_SCRIPT',
  // Not in SPEC §5.4; scripts/add-department.ts (WP2).
  'DEPARTMENT_ADDED_BY_SCRIPT',
] as const;

export type AuditAction = (typeof AUDIT_ACTIONS)[number];

export interface AuditRecordInput {
  actorUserId: string | null;
  action: AuditAction;
  entityType: string;
  entityId?: string | null;
  /** Changed fields only; never file bytes or passwords. */
  oldValues?: Record<string, unknown> | null;
  newValues?: Record<string, unknown> | null;
}

/**
 * Writes the audit trail. Pass the transaction's `EntityManager` so the entry commits or rolls
 * back with the change; outside a transaction a failed write is logged, never thrown.
 */
@Injectable()
export class AuditService {
  private readonly logger = new Logger(AuditService.name);

  constructor(
    @InjectRepository(AuditLogEntity)
    private readonly logs: Repository<AuditLogEntity>,
  ) {}

  async record(input: AuditRecordInput, manager?: EntityManager): Promise<void> {
    const repository = manager ? manager.getRepository(AuditLogEntity) : this.logs;
    const entry = repository.create({
      actorUserId: input.actorUserId,
      action: input.action,
      entityType: input.entityType,
      entityId: input.entityId ?? null,
      oldValues: input.oldValues ?? null,
      newValues: input.newValues ?? null,
    });

    if (manager) {
      await repository.save(entry);
      return;
    }

    try {
      await repository.save(entry);
    } catch (error) {
      this.logger.error(`Failed to write audit entry ${input.action}`, error as Error);
    }
  }
}
