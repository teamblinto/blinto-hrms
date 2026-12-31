import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import {
  AttendanceCorrectionEntity,
  AttendanceExceptionEntity,
  AttendanceRecordEntity,
  AttendanceWarningEntity,
  AttendanceWarningEventEntity,
  MonthlyAwardEntity,
  OfficeTimeChangeEntity,
  OfficeTimeVersionEntity,
  UserEntity,
} from '../../database/entities';
import { FilesModule } from '../files/files.module';
import { AttendanceQueryService } from './attendance-query.service';
import { AttendanceController } from './attendance.controller';
import { AwardCloseJob } from './award-close.job';
import { AwardsService } from './awards.service';
import { ClockController } from './clock.controller';
import { ClockService } from './clock.service';
import { CorrectionsController } from './corrections.controller';
import { CorrectionsService } from './corrections.service';
import { DayRecordsService } from './day-records.service';
import { ExceptionsService } from './exceptions.service';
import { IntegrationController } from './integration.controller';
import { LateService } from './late.service';
import { MonthService } from './month.service';
import { OfficeTimeController } from './office-time.controller';
import { OfficeTimeService } from './office-time.service';
import { ReportsService } from './reports.service';
import { ScoresService } from './scores.service';
import { TeamService } from './team.service';

/**
 * Attendance (WP3, SPEC §7.2–7.7). Exports `AttendanceQueryService` for other modules (§5.2), and
 * `AwardsService` so the holiday editor can recompute closed months.
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([
      AttendanceRecordEntity,
      AttendanceCorrectionEntity,
      AttendanceExceptionEntity,
      AttendanceWarningEntity,
      AttendanceWarningEventEntity,
      OfficeTimeVersionEntity,
      OfficeTimeChangeEntity,
      MonthlyAwardEntity,
      UserEntity,
    ]),
    FilesModule,
  ],
  controllers: [
    ClockController,
    AttendanceController,
    CorrectionsController,
    OfficeTimeController,
    IntegrationController,
  ],
  providers: [
    OfficeTimeService,
    DayRecordsService,
    ClockService,
    CorrectionsService,
    ExceptionsService,
    AwardsService,
    AwardCloseJob,
    MonthService,
    LateService,
    ReportsService,
    TeamService,
    ScoresService,
    AttendanceQueryService,
  ],
  exports: [AttendanceQueryService, AwardsService, LateService],
})
export class AttendanceModule {}
