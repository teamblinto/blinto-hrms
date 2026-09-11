import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import {
  AttendancePolicyEntity,
  AttendancePolicyVersionEntity,
  AttendanceRecordEntity,
  AttendanceSessionEntity,
  HolidayEntity,
  LeaveRequestDayEntity,
} from '../../database/entities';
import { UsersModule } from '../users/users.module';
import { AttendanceController } from './attendance.controller';
import { AttendanceService } from './attendance.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      AttendancePolicyEntity,
      AttendancePolicyVersionEntity,
      AttendanceRecordEntity,
      AttendanceSessionEntity,
      // For the history series: which days were holidays, and which were leave.
      HolidayEntity,
      LeaveRequestDayEntity,
    ]),
    UsersModule,
  ],
  controllers: [AttendanceController],
  providers: [AttendanceService],
  exports: [AttendanceService],
})
export class AttendanceModule {}
