import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { QuoteEntity } from '../../database/entities';
import { AttendanceModule } from '../attendance/attendance.module';
import { LeaveModule } from '../leave/leave.module';
import { SettingsModule } from '../settings/settings.module';
import { UsersModule } from '../users/users.module';
import { DashboardController } from './dashboard.controller';
import { QuotesService } from './quotes.service';

@Module({
  // `SettingsModule` for the organisation's timezone, which is what decides when the daily
  // quotation changes over.
  imports: [
    TypeOrmModule.forFeature([QuoteEntity]),
    AttendanceModule,
    LeaveModule,
    SettingsModule,
    UsersModule,
  ],
  controllers: [DashboardController],
  providers: [QuotesService],
})
export class DashboardModule {}
