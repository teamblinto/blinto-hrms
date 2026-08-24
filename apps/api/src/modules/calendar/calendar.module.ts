import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import {
  AttendancePolicyEntity,
  AttendancePolicyVersionEntity,
  CompanyEventEntity,
  DepartmentEntity,
  HolidayEntity,
  LeaveRequestEntity,
  UserEntity,
} from '../../database/entities';
import { SettingsModule } from '../settings/settings.module';
import { CalendarController } from './calendar.controller';
import { CalendarService } from './calendar.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      CompanyEventEntity,
      LeaveRequestEntity,
      HolidayEntity,
      UserEntity,
      DepartmentEntity,
      // Read-only here: the calendar derives the weekend from the working days on the
      // version in force, and the configuration module remains the only writer.
      AttendancePolicyEntity,
      AttendancePolicyVersionEntity,
    ]),
    SettingsModule,
  ],
  controllers: [CalendarController],
  providers: [CalendarService],
  exports: [CalendarService],
})
export class CalendarModule {}
