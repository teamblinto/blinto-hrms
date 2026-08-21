import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import {
  AttendancePolicyVersionEntity,
  AttendanceRecordEntity,
  AttendanceSessionEntity,
  LeaveRequestDayEntity,
} from '../../database/entities';
import { UsersModule } from '../users/users.module';
import { AttendanceController } from './attendance.controller';
import { AttendanceService } from './attendance.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      AttendancePolicyVersionEntity,
      AttendanceRecordEntity,
      AttendanceSessionEntity,
      LeaveRequestDayEntity,
    ]),
    UsersModule,
  ],
  controllers: [AttendanceController],
  providers: [AttendanceService],
  exports: [AttendanceService],
})
export class AttendanceModule {}
