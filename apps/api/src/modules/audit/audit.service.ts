import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, type EntityManager } from 'typeorm';

import { AuditLogEntity } from '../../database/entities';

/** Actions recorded in the audit trail. Verb-shaped so a log reads as a sentence. */
export const AuditAction = {
  SIGNUP_APPROVED: 'SIGNUP_APPROVED',
  SIGNUP_REJECTED: 'SIGNUP_REJECTED',
  EMPLOYEE_CREATED: 'EMPLOYEE_CREATED',
  EMPLOYEE_UPDATED: 'EMPLOYEE_UPDATED',
  EMPLOYEE_ROLE_CHANGED: 'EMPLOYEE_ROLE_CHANGED',
  /**
   * Somebody's manager was named, changed, or cleared.
   *
   * Recorded apart from an ordinary employee edit because it hands out or takes away an
   * approval queue: it is closer to a change of access than to a corrected phone number, and
   * whoever reads this log after a disputed decision is looking for exactly this line.
   */
  EMPLOYEE_MANAGER_CHANGED: 'EMPLOYEE_MANAGER_CHANGED',
  EMPLOYEE_STATUS_CHANGED: 'EMPLOYEE_STATUS_CHANGED',
  /** Offboarded. A soft delete, so this is the only record that it happened. */
  EMPLOYEE_DELETED: 'EMPLOYEE_DELETED',
  EMPLOYEE_RESTORED: 'EMPLOYEE_RESTORED',
  EMPLOYEE_PURGED: 'EMPLOYEE_PURGED',
  EMPLOYEE_PASSWORD_RESET: 'EMPLOYEE_PASSWORD_RESET',
  /** Capabilities granted, revoked, or returned to the role's defaults. */
  EMPLOYEE_PERMISSIONS_CHANGED: 'EMPLOYEE_PERMISSIONS_CHANGED',
  ANNOUNCEMENT_CREATED: 'ANNOUNCEMENT_CREATED',
  ANNOUNCEMENT_UPDATED: 'ANNOUNCEMENT_UPDATED',
  ANNOUNCEMENT_ARCHIVED: 'ANNOUNCEMENT_ARCHIVED',
  POLL_CREATED: 'POLL_CREATED',
  POLL_UPDATED: 'POLL_UPDATED',
  /** Closed by hand, before whatever deadline it had. */
  POLL_CLOSED: 'POLL_CLOSED',
  POLL_ARCHIVED: 'POLL_ARCHIVED',
  EVENT_CREATED: 'EVENT_CREATED',
  EVENT_UPDATED: 'EVENT_UPDATED',
  EVENT_CANCELLED: 'EVENT_CANCELLED',
  ATTENDANCE_AUTO_CLOSED: 'ATTENDANCE_AUTO_CLOSED',
  ATTENDANCE_CORRECTED: 'ATTENDANCE_CORRECTED',
  /** A manager marked a day as an unauthorised absence, or withdrew the mark. */
  ATTENDANCE_ABSENCE_MARKED: 'ATTENDANCE_ABSENCE_MARKED',
  ATTENDANCE_ABSENCE_UNMARKED: 'ATTENDANCE_ABSENCE_UNMARKED',
  LEAVE_SUBMITTED: 'LEAVE_SUBMITTED',
  LEAVE_UPDATED: 'LEAVE_UPDATED',
  LEAVE_APPROVED: 'LEAVE_APPROVED',
  LEAVE_REJECTED: 'LEAVE_REJECTED',
  LEAVE_CANCELLED: 'LEAVE_CANCELLED',
  /**
   * The notice policy approved a request without anybody deciding it.
   *
   * Recorded apart from an ordinary approval precisely because there is no reviewer to name:
   * whoever reads this log afterwards needs to see that the rule granted the leave, not to
   * find a blank where a person should be.
   */
  LEAVE_AUTO_APPROVED: 'LEAVE_AUTO_APPROVED',
  /** A manager asked to call off approved leave. Nothing changes until the employee agrees. */
  LEAVE_CANCELLATION_PROPOSED: 'LEAVE_CANCELLATION_PROPOSED',
  /** The employee agreed to their manager's cancellation, and the leave is off. */
  LEAVE_CANCELLED_BY_MANAGER: 'LEAVE_CANCELLED_BY_MANAGER',
  /** The employee kept their leave when the manager asked to cancel it. */
  LEAVE_CANCELLATION_DECLINED: 'LEAVE_CANCELLATION_DECLINED',
  /** A manager suggested different dates for leave already granted. */
  LEAVE_CHANGE_PROPOSED: 'LEAVE_CHANGE_PROPOSED',
  LEAVE_CHANGE_ACCEPTED: 'LEAVE_CHANGE_ACCEPTED',
  LEAVE_CHANGE_DECLINED: 'LEAVE_CHANGE_DECLINED',
  /** A manager recorded whether the work was handed over. Ten points either way. */
  LEAVE_HANDOVER_MARKED: 'LEAVE_HANDOVER_MARKED',
  /** An employee asked to cancel leave that had already been approved. */
  LEAVE_CANCELLATION_REQUESTED: 'LEAVE_CANCELLATION_REQUESTED',
  LEAVE_CANCELLATION_APPROVED: 'LEAVE_CANCELLATION_APPROVED',
  LEAVE_CANCELLATION_REJECTED: 'LEAVE_CANCELLATION_REJECTED',
  LEAVE_BALANCE_ADJUSTED: 'LEAVE_BALANCE_ADJUSTED',
  /**
   * HR approved leave although a team-mate already held approved leave on the same dates.
   * Records the team, the dates, the conflicting requests and the reason given.
   */
  LEAVE_TEAM_CAPACITY_OVERRIDDEN: 'LEAVE_TEAM_CAPACITY_OVERRIDDEN',
  /**
   * HR kept one approved request and rejected the team's other overlapping pending ones in a
   * single action. Each rejection is also recorded on its own request.
   */
  LEAVE_TEAM_CONFLICT_RESOLVED: 'LEAVE_TEAM_CONFLICT_RESOLVED',
  /** An administrator overrode, changed, or removed a deduction on somebody's score. */
  SCORE_ADJUSTMENT_CREATED: 'SCORE_ADJUSTMENT_CREATED',
  SCORE_ADJUSTMENT_UPDATED: 'SCORE_ADJUSTMENT_UPDATED',
  SCORE_ADJUSTMENT_REMOVED: 'SCORE_ADJUSTMENT_REMOVED',
  /** An allowance set by hand, or handed back to the rule that would otherwise apply. */
  LEAVE_ALLOCATION_SET: 'LEAVE_ALLOCATION_SET',
  LEAVE_TYPE_CREATED: 'LEAVE_TYPE_CREATED',
  LEAVE_TYPE_UPDATED: 'LEAVE_TYPE_UPDATED',
  HOLIDAY_CREATED: 'HOLIDAY_CREATED',
  HOLIDAY_UPDATED: 'HOLIDAY_UPDATED',
  ATTENDANCE_POLICY_UPDATED: 'ATTENDANCE_POLICY_UPDATED',
  ORGANIZATION_UPDATED: 'ORGANIZATION_UPDATED',
  TEAM_CREATED: 'TEAM_CREATED',
  TEAM_UPDATED: 'TEAM_UPDATED',
  /**
   * Somebody was appointed or removed as a team's lead.
   *
   * Recorded apart from an ordinary team edit because it hands out or takes away an approval
   * queue: it is closer to a change of access than to a rename, and whoever reads this log
   * after a disputed decision is looking for exactly this line.
   */
  TEAM_LEAD_CHANGED: 'TEAM_LEAD_CHANGED',
  TEAM_MEMBERS_CHANGED: 'TEAM_MEMBERS_CHANGED',
  /** A credential for another system was minted or cut off. The secret is never logged. */
  API_KEY_CREATED: 'API_KEY_CREATED',
  API_KEY_REVOKED: 'API_KEY_REVOKED',
  /** A new joiner's checklist was set up, edited, closed by hand, or reopened. */
  ONBOARDING_STARTED: 'ONBOARDING_STARTED',
  ONBOARDING_UPDATED: 'ONBOARDING_UPDATED',
  ONBOARDING_COMPLETED: 'ONBOARDING_COMPLETED',
  ONBOARDING_REOPENED: 'ONBOARDING_REOPENED',
  /** Somebody sent an employee a link into the team's Telegram group. Never the link itself. */
  TELEGRAM_TEAM_INVITE_SENT: 'TELEGRAM_TEAM_INVITE_SENT',
} as const;

export type AuditAction = (typeof AuditAction)[keyof typeof AuditAction];

export interface AuditRecordInput {
  actorUserId: string | null;
  action: AuditAction;
  entityType: string;
  entityId?: string | null;
  oldValues?: Record<string, unknown> | null;
  newValues?: Record<string, unknown> | null;
}

/**
 * Writes the audit trail.
 *
 * Callers pass an `EntityManager` when the action belongs to a transaction, so the log
 * entry commits or rolls back with the change it describes -- an audit line for an
 * approval that never happened would be worse than no line at all.
 *
 * A failure to log outside a transaction is swallowed and reported to the application
 * log: auditing must never be the reason a user's action fails.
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

  async list(limit = 100): Promise<AuditLogEntity[]> {
    return this.logs.find({ order: { createdAt: 'DESC' }, take: limit });
  }
}
