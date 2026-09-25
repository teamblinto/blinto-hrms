import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import {
  AttendancePolicyEntity,
  AttendancePolicyVersionEntity,
  EmployeeTypeEntity,
  HolidayEntity,
  LeaveBalanceEntity,
  LeaveBalanceTransactionEntity,
  LeaveRequestEntity,
  LeaveEntitlementEntity,
  LeaveTypeEntity,
  UserEntity,
} from '../../database/entities';
import { AttendanceModule } from '../attendance/attendance.module';
import { SettingsModule } from '../settings/settings.module';
import { UsersModule } from '../users/users.module';
import { LeaveEntitlementService } from './leave-entitlement.service';
import { LeaveNocService } from './leave-noc.service';
import { LeaveScoreService } from './leave-score.service';
import { LeaveController } from './leave.controller';
import { LeaveService } from './leave.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      LeaveRequestEntity,
      LeaveBalanceEntity,
      LeaveBalanceTransactionEntity,
      LeaveTypeEntity,
      HolidayEntity,
      // Entitlement counts the office's working days, so it reads the roster, the holiday
      // list, and the attendance policy that decides which weekdays the office is open.
      LeaveEntitlementEntity,
      UserEntity,
      // Which leave an employee may apply for is a property of their employment.
      EmployeeTypeEntity,
      AttendancePolicyEntity,
      AttendancePolicyVersionEntity,
    ]),
    UsersModule,
    // The leave score asks the attendance series whether refused leave was taken anyway.
    AttendanceModule,
    // The certificate is written on the organisation's own name and reads its timezone to
    // put the office's calendar day on the page rather than the server's.
    SettingsModule,
  ],
  controllers: [LeaveController],
  providers: [LeaveService, LeaveEntitlementService, LeaveScoreService, LeaveNocService],
  exports: [LeaveService, LeaveEntitlementService, LeaveScoreService],
})
export class LeaveModule {}
