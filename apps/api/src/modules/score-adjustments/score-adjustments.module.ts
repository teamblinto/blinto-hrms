import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { ScoreAdjustmentEntity } from '../../database/entities';
import { AttendanceModule } from '../attendance/attendance.module';
import { LeaveModule } from '../leave/leave.module';
import { UsersModule } from '../users/users.module';
import { ScoreAdjustmentsController } from './score-adjustments.controller';
import { ScoreAdjustmentsService } from './score-adjustments.service';

/**
 * The write side of score adjustments, for administrators. It recalculates the affected
 * score after every change, which is why it sits above the attendance and leave modules.
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([ScoreAdjustmentEntity]),
    AttendanceModule,
    LeaveModule,
    UsersModule,
  ],
  controllers: [ScoreAdjustmentsController],
  providers: [ScoreAdjustmentsService],
})
export class ScoreAdjustmentsModule {}
