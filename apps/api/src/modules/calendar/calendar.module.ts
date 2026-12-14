import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { CompanyEventEntity, HolidayEntity, LeaveRequestEntity } from '../../database/entities';
import { AttendanceModule } from '../attendance/attendance.module';
import { LeaveModule } from '../leave/leave.module';
import { CalendarController } from './calendar.controller';
import { CalendarService } from './calendar.service';
import { EventsService } from './events.service';
import { HolidaysAdminService } from './holidays-admin.service';

/** Calendar month, events, holidays and HR's holiday editor, "Coming up" (SPEC §7.17). */
@Module({
  imports: [
    TypeOrmModule.forFeature([CompanyEventEntity, HolidayEntity, LeaveRequestEntity]),
    LeaveModule,
    AttendanceModule,
  ],
  controllers: [CalendarController],
  providers: [CalendarService, EventsService, HolidaysAdminService],
  exports: [CalendarService],
})
export class CalendarModule {}
