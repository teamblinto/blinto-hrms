import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import {
  AttendanceAbsenceEntity,
  AttendancePolicyEntity,
  AttendancePolicyVersionEntity,
  AttendanceRecordEntity,
  AttendanceSessionEntity,
  HolidayEntity,
  LeaveRequestDayEntity,
} from '../../database/entities';
import { ScoreAdjustmentLookupModule } from '../score-adjustments/score-adjustment-lookup.module';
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
      // The manager's marks, which are what make a gap an absence that costs anything.
      AttendanceAbsenceEntity,
    ]),
    UsersModule,
    // The score reads an administrator's overrides for the month on the way out.
    ScoreAdjustmentLookupModule,
  ],
  controllers: [AttendanceController],
  providers: [AttendanceService],
  exports: [AttendanceService],
})
export class AttendanceModule {}
