import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import {
  AttendancePolicyEntity,
  AttendancePolicyVersionEntity,
  HolidayEntity,
  LeaveAccrualProgressEntity,
  LeaveBalanceEntity,
  LeaveBalanceTransactionEntity,
  LeaveRequestEntity,
  LeaveTypeEntity,
  UserEntity,
} from '../../database/entities';
import { UsersModule } from '../users/users.module';
import { LeaveAccrualService } from './leave-accrual.service';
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
      // Earned leave counts the office's working days, so it reads the roster, the holiday
      // list, and the attendance policy that decides which weekdays the office is open.
      LeaveAccrualProgressEntity,
      UserEntity,
      AttendancePolicyEntity,
      AttendancePolicyVersionEntity,
    ]),
    UsersModule,
  ],
  controllers: [LeaveController],
  providers: [LeaveService, LeaveAccrualService],
  exports: [LeaveService, LeaveAccrualService],
})
export class LeaveModule {}
