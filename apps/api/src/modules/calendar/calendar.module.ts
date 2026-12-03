import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { CompanyEventEntity, HolidayEntity, LeaveRequestEntity } from '../../database/entities';
import { CalendarController } from './calendar.controller';
import { CalendarService } from './calendar.service';
import { EventsService } from './events.service';

/** Calendar month, events, holidays, "Coming up" (SPEC §7.17). */
@Module({
  imports: [TypeOrmModule.forFeature([CompanyEventEntity, HolidayEntity, LeaveRequestEntity])],
  controllers: [CalendarController],
  providers: [CalendarService, EventsService],
  exports: [CalendarService],
})
export class CalendarModule {}
