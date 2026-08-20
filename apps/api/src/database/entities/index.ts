import { AnnouncementEntity } from './announcement.entity';
import { AttendancePolicyVersionEntity } from './attendance-policy-version.entity';
import { AttendancePolicyEntity } from './attendance-policy.entity';
import { AttendanceRecordEntity } from './attendance-record.entity';
import { AttendanceSessionEntity } from './attendance-session.entity';
import { AuditLogEntity } from './audit-log.entity';
import { CompanyEventEntity } from './company-event.entity';
import { DepartmentEntity } from './department.entity';
import { DesignationEntity } from './designation.entity';
import { HolidayEntity } from './holiday.entity';
import { LeaveBalanceTransactionEntity } from './leave-balance-transaction.entity';
import { LeaveBalanceEntity } from './leave-balance.entity';
import { LeaveRequestDayEntity } from './leave-request-day.entity';
import { LeaveRequestEntity } from './leave-request.entity';
import { LeaveTypeEntity } from './leave-type.entity';
import { NotificationRecipientEntity } from './notification-recipient.entity';
import { NotificationEntity } from './notification.entity';
import { OrganizationSettingsEntity } from './organization-settings.entity';
import { SessionEntity } from './session.entity';
import { UserEntity } from './user.entity';

export { AnnouncementEntity } from './announcement.entity';
export { AttendancePolicyVersionEntity } from './attendance-policy-version.entity';
export { AttendancePolicyEntity } from './attendance-policy.entity';
export { AttendanceRecordEntity } from './attendance-record.entity';
export { AttendanceSessionEntity } from './attendance-session.entity';
export { AuditLogEntity } from './audit-log.entity';
export { CompanyEventEntity } from './company-event.entity';
export { DepartmentEntity } from './department.entity';
export { DesignationEntity } from './designation.entity';
export { HolidayEntity } from './holiday.entity';
export { LeaveBalanceTransactionEntity } from './leave-balance-transaction.entity';
export { LeaveBalanceEntity } from './leave-balance.entity';
export { LeaveRequestDayEntity } from './leave-request-day.entity';
export { LeaveRequestEntity } from './leave-request.entity';
export { LeaveTypeEntity } from './leave-type.entity';
export { NotificationRecipientEntity } from './notification-recipient.entity';
export { NotificationEntity } from './notification.entity';
export { OrganizationSettingsEntity } from './organization-settings.entity';
export { SessionEntity, type Session } from './session.entity';
export { UserEntity, type User } from './user.entity';

/**
 * Every entity, for the standalone DataSource used by the migration CLI and by scripts
 * that run outside the Nest container. Inside the application `autoLoadEntities` picks
 * these up from the feature modules that register them instead.
 */
export const ENTITIES = [
  AnnouncementEntity,
  AttendancePolicyEntity,
  AttendancePolicyVersionEntity,
  AttendanceRecordEntity,
  AttendanceSessionEntity,
  AuditLogEntity,
  CompanyEventEntity,
  DepartmentEntity,
  DesignationEntity,
  HolidayEntity,
  LeaveBalanceEntity,
  LeaveBalanceTransactionEntity,
  LeaveRequestEntity,
  LeaveRequestDayEntity,
  LeaveTypeEntity,
  NotificationEntity,
  NotificationRecipientEntity,
  OrganizationSettingsEntity,
  SessionEntity,
  UserEntity,
];
