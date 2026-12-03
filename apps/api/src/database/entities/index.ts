import { ApiKeyEntity } from './api-key.entity';
import { AttendanceCorrectionEntity } from './attendance-correction.entity';
import { AttendanceExceptionEntity } from './attendance-exception.entity';
import { AttendanceRecordEntity } from './attendance-record.entity';
import { AuditLogEntity } from './audit-log.entity';
import { CompanyEventEntity } from './company-event.entity';
import { DepartmentLeadChangeEntity } from './department-lead-change.entity';
import { DepartmentEntity } from './department.entity';
import { EmploymentTypeChangeEntity } from './employment-type-change.entity';
import { FileEntity } from './file.entity';
import { HolidayEntity } from './holiday.entity';
import { LeaveRequestEntity } from './leave-request.entity';
import { LeaveRuleChangeEntity } from './leave-rule-change.entity';
import { LeaveRuleVersionEntity } from './leave-rule-version.entity';
import { LeaveYearBalanceEntity } from './leave-year-balance.entity';
import { MonthlyAwardEntity } from './monthly-award.entity';
import { NotificationReadEntity } from './notification-read.entity';
import { OfficeTimeChangeEntity } from './office-time-change.entity';
import { OfficeTimeVersionEntity } from './office-time-version.entity';
import { OrganizationSettingsEntity } from './organization-settings.entity';
import { SessionEntity } from './session.entity';
import { UserEntity } from './user.entity';

export { ApiKeyEntity } from './api-key.entity';
export { AttendanceCorrectionEntity } from './attendance-correction.entity';
export { AttendanceExceptionEntity } from './attendance-exception.entity';
export { AttendanceRecordEntity, type ClockSource } from './attendance-record.entity';
export { AuditLogEntity } from './audit-log.entity';
export { CompanyEventEntity } from './company-event.entity';
export { DepartmentLeadChangeEntity } from './department-lead-change.entity';
export { DepartmentEntity } from './department.entity';
export { EmploymentTypeChangeEntity } from './employment-type-change.entity';
export { FileEntity } from './file.entity';
export { HolidayEntity } from './holiday.entity';
export { LeaveRequestEntity } from './leave-request.entity';
export { LeaveRuleChangeEntity } from './leave-rule-change.entity';
export { LeaveRuleVersionEntity } from './leave-rule-version.entity';
export { LeaveYearBalanceEntity } from './leave-year-balance.entity';
export { MonthlyAwardEntity } from './monthly-award.entity';
export { NotificationReadEntity } from './notification-read.entity';
export { OfficeTimeChangeEntity } from './office-time-change.entity';
export { OfficeTimeVersionEntity } from './office-time-version.entity';
export { OrganizationSettingsEntity } from './organization-settings.entity';
export { SessionEntity, type Session } from './session.entity';
export { UserEntity, type User, type UserStatus } from './user.entity';

/**
 * Every V2 entity: the single list the connection maps (`autoLoadEntities` is off). Dead V1
 * tables (SPEC §1.20) have no entity; they stay in the database until the contract release.
 */
export const ENTITIES = [
  ApiKeyEntity,
  AttendanceCorrectionEntity,
  AttendanceExceptionEntity,
  AttendanceRecordEntity,
  AuditLogEntity,
  CompanyEventEntity,
  DepartmentEntity,
  DepartmentLeadChangeEntity,
  EmploymentTypeChangeEntity,
  FileEntity,
  HolidayEntity,
  LeaveRequestEntity,
  LeaveRuleChangeEntity,
  LeaveRuleVersionEntity,
  LeaveYearBalanceEntity,
  MonthlyAwardEntity,
  NotificationReadEntity,
  OfficeTimeChangeEntity,
  OfficeTimeVersionEntity,
  OrganizationSettingsEntity,
  SessionEntity,
  UserEntity,
];
