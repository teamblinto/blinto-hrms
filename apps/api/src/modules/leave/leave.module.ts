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
import { ScoreAdjustmentLookupModule } from '../score-adjustments/score-adjustment-lookup.module';
import { UsersModule } from '../users/users.module';
import { LeaveEntitlementService } from './leave-entitlement.service';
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
    // And reads an administrator's overrides for the month on the way out.
    ScoreAdjustmentLookupModule,
  ],
  controllers: [LeaveController],
  providers: [LeaveService, LeaveEntitlementService, LeaveScoreService],
  exports: [LeaveService, LeaveEntitlementService, LeaveScoreService],
})
export class LeaveModule {}
