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
import { TeamsModule } from '../teams/teams.module';
import { UsersModule } from '../users/users.module';
import { LeaveEntitlementService } from './leave-entitlement.service';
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
    // The approval queue is scoped by the organisation chart: a lead sees their own team.
    TeamsModule,
  ],
  controllers: [LeaveController],
  providers: [LeaveService, LeaveEntitlementService],
  exports: [LeaveService, LeaveEntitlementService],
})
export class LeaveModule {}
