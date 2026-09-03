import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import {
  AttendancePolicyBreakEntity,
  AttendancePolicyEntity,
  AttendancePolicyVersionEntity,
  DepartmentEntity,
  DesignationEntity,
  EmployeeTypeEntity,
  HolidayEntity,
  LeaveTypeEntity,
} from '../../database/entities';
import { TelegramModule } from '../telegram/telegram.module';
import { ConfigurationController } from './configuration.controller';
import { ConfigurationService } from './configuration.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      DepartmentEntity,
      DesignationEntity,
      EmployeeTypeEntity,
      LeaveTypeEntity,
      HolidayEntity,
      AttendancePolicyEntity,
      AttendancePolicyVersionEntity,
      AttendancePolicyBreakEntity,
    ]),
    // For one read: whether a bot token exists, which is the difference between reminders
    // being switched off and being unable to send.
    TelegramModule,
  ],
  controllers: [ConfigurationController],
  providers: [ConfigurationService],
  exports: [ConfigurationService],
})
export class ConfigurationModule {}
