import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { ScoreAdjustmentEntity } from '../../database/entities';
import { ScoreAdjustmentLookup } from './score-adjustment-lookup.service';

/**
 * The read side of score adjustments, imported by the attendance and leave modules.
 *
 * Kept apart from {@link ScoreAdjustmentsModule}, which needs both of those modules to
 * recalculate a score after a change -- one module holding both halves would be a cycle.
 */
@Module({
  imports: [TypeOrmModule.forFeature([ScoreAdjustmentEntity])],
  providers: [ScoreAdjustmentLookup],
  exports: [ScoreAdjustmentLookup],
})
export class ScoreAdjustmentLookupModule {}
