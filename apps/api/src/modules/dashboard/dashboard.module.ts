import { Module } from '@nestjs/common';

import { AttendanceModule } from '../attendance/attendance.module';
import { LeaveModule } from '../leave/leave.module';
import { UsersModule } from '../users/users.module';
import { DashboardController } from './dashboard.controller';

@Module({
  imports: [AttendanceModule, LeaveModule, UsersModule],
  controllers: [DashboardController],
})
export class DashboardModule {}
