import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import {
  DepartmentEntity,
  DepartmentLeadChangeEntity,
  EmploymentTypeChangeEntity,
  NotificationReadEntity,
} from '../../database/entities';
import { AttendanceQueryService } from '../attendance/attendance-query.service';
import { AttendanceModule } from '../attendance/attendance.module';
import { AnnouncementsModule } from '../announcements/announcements.module';
import { CalendarModule } from '../calendar/calendar.module';
import { LeaveQueryService } from '../leave/leave-query.service';
import { LeaveModule } from '../leave/leave.module';
import { OnboardingModule } from '../onboarding/onboarding.module';
import { NotificationsController } from './notifications.controller';
import { NotificationsService } from './notifications.service';
import { AttendanceQueries, LeaveQueries } from './query-ports';
import { ReadsPruneJob } from './reads-prune.job';
import { ReadsService } from './reads.service';

/** Derived notifications, read state and nav counts (SPEC §7.14). */
@Module({
  imports: [
    TypeOrmModule.forFeature([
      DepartmentEntity,
      DepartmentLeadChangeEntity,
      EmploymentTypeChangeEntity,
      NotificationReadEntity,
    ]),
    AnnouncementsModule,
    CalendarModule,
    AttendanceModule,
    LeaveModule,
    OnboardingModule,
  ],
  controllers: [NotificationsController],
  providers: [
    NotificationsService,
    ReadsService,
    ReadsPruneJob,
    { provide: AttendanceQueries, useExisting: AttendanceQueryService },
    { provide: LeaveQueries, useExisting: LeaveQueryService },
  ],
})
export class NotificationsModule {}
