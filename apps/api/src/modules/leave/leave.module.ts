import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { FileEntity } from '../../database/entities';
import { AttendanceModule } from '../attendance/attendance.module';
import { FilesModule } from '../files/files.module';
import { BalancesService } from './balances.service';
import { CategoriesService } from './categories.service';
import { DecisionsService } from './decisions.service';
import { DraftsService } from './drafts.service';
import { LeaveBalancesController } from './leave-balances.controller';
import { LeaveIntegrationController } from './integration.controller';
import { LeaveQueryService } from './leave-query.service';
import { LeaveRequestsController } from './leave-requests.controller';
import { LeaveRulesController } from './leave-rules.controller';
import { PreviewService } from './preview.service';
import { RequestsService } from './requests.service';
import { RolloverJob } from './rollover.job';
import { RolloverService } from './rollover.service';
import { RulesService } from './rules.service';
import { ScheduledChangesJob } from './scheduled-changes.job';
import { ScheduledChangesService } from './scheduled-changes.service';
import { ScoresService } from './scores.service';
import { ViewsService } from './views.service';
import { WorldService } from './world.service';

/**
 * Leave (WP4, SPEC §7.8-7.12, §7.15). Exports `LeaveQueryService` (§5.2), plus `WorldService` and
 * `RolloverService` for the holiday editor's recalculation.
 */
@Module({
  imports: [TypeOrmModule.forFeature([FileEntity]), FilesModule, AttendanceModule],
  controllers: [
    LeaveIntegrationController,
    LeaveRulesController,
    LeaveBalancesController,
    LeaveRequestsController,
  ],
  providers: [
    WorldService,
    ViewsService,
    DraftsService,
    PreviewService,
    RequestsService,
    DecisionsService,
    RulesService,
    CategoriesService,
    BalancesService,
    ScheduledChangesService,
    ScheduledChangesJob,
    RolloverService,
    RolloverJob,
    ScoresService,
    LeaveQueryService,
  ],
  exports: [
    LeaveQueryService,
    WorldService,
    RolloverService,
    BalancesService,
    ScheduledChangesService,
  ],
})
export class LeaveModule {}
