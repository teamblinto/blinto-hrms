import { AnnouncementEntity } from './announcement.entity';
import { ApiKeyEntity } from './api-key.entity';
import { AttendanceAbsenceEntity } from './attendance-absence.entity';
import { AttendancePolicyBreakEntity } from './attendance-policy-break.entity';
import { AttendancePolicyVersionEntity } from './attendance-policy-version.entity';
import { AttendancePolicyEntity } from './attendance-policy.entity';
import { AttendanceRecordEntity } from './attendance-record.entity';
import { AttendanceSessionEntity } from './attendance-session.entity';
import { AuditLogEntity } from './audit-log.entity';
import { CompanyEventEntity } from './company-event.entity';
import { DepartmentEntity } from './department.entity';
import { DesignationEntity } from './designation.entity';
import { EmployeeTypeEntity } from './employee-type.entity';
import { HolidayEntity } from './holiday.entity';
import { LeaveAccrualProgressEntity } from './leave-accrual-progress.entity';
import { LeaveAnnouncementEntity } from './leave-announcement.entity';
import { LeaveEntitlementEntity } from './leave-entitlement.entity';
import { LeaveBalanceTransactionEntity } from './leave-balance-transaction.entity';
import { LeaveBalanceEntity } from './leave-balance.entity';
import { LeaveRequestDayEntity } from './leave-request-day.entity';
import { LeaveRequestEntity } from './leave-request.entity';
import { LeaveTypeEntity } from './leave-type.entity';
import { NotificationRecipientEntity } from './notification-recipient.entity';
import { NotificationEntity } from './notification.entity';
import { OnboardingDocumentEntity } from './onboarding-document.entity';
import { OnboardingEntity } from './onboarding.entity';
import { OrganizationSettingsEntity } from './organization-settings.entity';
import { PollOptionEntity } from './poll-option.entity';
import { PollVoteEntity } from './poll-vote.entity';
import { PollEntity } from './poll.entity';
import { QuoteEntity } from './quote.entity';
import { ReminderDeliveryEntity } from './reminder-delivery.entity';
import { ScoreAdjustmentEntity } from './score-adjustment.entity';
import { SessionEntity } from './session.entity';
import { TeamEntity } from './team.entity';
import { TelegramDigestDeliveryEntity } from './telegram-digest-delivery.entity';
import { TelegramLinkTokenEntity } from './telegram-link-token.entity';
import { TelegramTeamInviteEntity } from './telegram-team-invite.entity';
import { UserPermissionOverrideEntity } from './user-permission-override.entity';
import { UserEntity } from './user.entity';

export { AnnouncementEntity } from './announcement.entity';
export { ApiKeyEntity } from './api-key.entity';
export { AttendanceAbsenceEntity } from './attendance-absence.entity';
export { AttendancePolicyBreakEntity } from './attendance-policy-break.entity';
export { AttendancePolicyVersionEntity } from './attendance-policy-version.entity';
export { AttendancePolicyEntity } from './attendance-policy.entity';
export { AttendanceRecordEntity } from './attendance-record.entity';
export { AttendanceSessionEntity } from './attendance-session.entity';
export { AuditLogEntity } from './audit-log.entity';
export { CompanyEventEntity } from './company-event.entity';
export { DepartmentEntity } from './department.entity';
export { DesignationEntity } from './designation.entity';
export { EmployeeTypeEntity } from './employee-type.entity';
export { HolidayEntity } from './holiday.entity';
export { LeaveAccrualProgressEntity } from './leave-accrual-progress.entity';
export { LeaveAnnouncementEntity } from './leave-announcement.entity';
export { LeaveEntitlementEntity } from './leave-entitlement.entity';
export { LeaveBalanceTransactionEntity } from './leave-balance-transaction.entity';
export { LeaveBalanceEntity } from './leave-balance.entity';
export { LeaveRequestDayEntity } from './leave-request-day.entity';
export { LeaveRequestEntity } from './leave-request.entity';
export { LeaveTypeEntity } from './leave-type.entity';
export { NotificationRecipientEntity } from './notification-recipient.entity';
export { NotificationEntity } from './notification.entity';
export { OnboardingDocumentEntity } from './onboarding-document.entity';
export { OnboardingEntity } from './onboarding.entity';
export { OrganizationSettingsEntity } from './organization-settings.entity';
export { PollOptionEntity } from './poll-option.entity';
export { PollVoteEntity } from './poll-vote.entity';
export { PollEntity } from './poll.entity';
export { QuoteEntity } from './quote.entity';
export { ReminderDeliveryEntity } from './reminder-delivery.entity';
export { ScoreAdjustmentEntity } from './score-adjustment.entity';
export { TelegramDigestDeliveryEntity } from './telegram-digest-delivery.entity';
export { TelegramLinkTokenEntity } from './telegram-link-token.entity';
export { TelegramTeamInviteEntity } from './telegram-team-invite.entity';
export { SessionEntity, type Session } from './session.entity';
export { TeamEntity } from './team.entity';
export { UserPermissionOverrideEntity } from './user-permission-override.entity';
export { UserEntity, type User } from './user.entity';

/**
 * Every entity, for the standalone DataSource used by the migration CLI and by scripts
 * that run outside the Nest container. Inside the application `autoLoadEntities` picks
 * these up from the feature modules that register them instead.
 */
/**
 * Every entity the connection maps, and the list the migration CLI generates against.
 *
 * `DatabaseModule` sets `autoLoadEntities: false`, so this array is the only way an entity
 * reaches the connection. Adding an entity file without adding it here fails at boot rather
 * than at deploy, which is the point: with auto-loading on, a feature module could map a
 * table the CLI never saw, and `migration:generate` would report no changes for a schema that
 * was actually missing.
 *
 * A note on `migration:generate`, because the output is misleading: several columns declare an
 * explicit `enumName` -- some so that one PostgreSQL type is shared by more than one column,
 * such as `attendance_source_enum` across a session's start and end. TypeORM compares enums by
 * its own derived name (`{table}_{column}_enum`), so every shared type looks absent to it and
 * every generated migration contains a drop-and-recreate of enum types that are already
 * correct. Those statements rewrite whole columns and are safe to delete from a generated
 * migration; the real changes are everything else. `migration:run` is unaffected -- the schema
 * it produces from an empty database has been verified against the entities.
 */
export const ENTITIES = [
  AnnouncementEntity,
  ApiKeyEntity,
  AttendanceAbsenceEntity,
  AttendancePolicyBreakEntity,
  AttendancePolicyEntity,
  AttendancePolicyVersionEntity,
  AttendanceRecordEntity,
  AttendanceSessionEntity,
  AuditLogEntity,
  CompanyEventEntity,
  DepartmentEntity,
  DesignationEntity,
  EmployeeTypeEntity,
  HolidayEntity,
  LeaveAccrualProgressEntity,
  LeaveAnnouncementEntity,
  LeaveBalanceEntity,
  LeaveEntitlementEntity,
  LeaveBalanceTransactionEntity,
  LeaveRequestEntity,
  LeaveRequestDayEntity,
  LeaveTypeEntity,
  NotificationEntity,
  NotificationRecipientEntity,
  OnboardingDocumentEntity,
  OnboardingEntity,
  OrganizationSettingsEntity,
  PollEntity,
  PollOptionEntity,
  PollVoteEntity,
  QuoteEntity,
  ReminderDeliveryEntity,
  ScoreAdjustmentEntity,
  SessionEntity,
  TeamEntity,
  TelegramDigestDeliveryEntity,
  TelegramLinkTokenEntity,
  TelegramTeamInviteEntity,
  UserEntity,
  UserPermissionOverrideEntity,
];
