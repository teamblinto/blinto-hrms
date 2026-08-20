import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import {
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
    ]),
    SettingsModule,
  ],
  controllers: [CalendarController],
  providers: [CalendarService],
  exports: [CalendarService],
})
export class CalendarModule {}
