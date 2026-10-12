import type { ScoreCriterion } from '@repo/types';
import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

import { SCORE_TYPE_VALUES, ScoreType } from '../enums';
import { UserEntity } from './user.entity';

/**
 * An administrator's override of one deduction on one person's monthly score.
 *
 * A correction layer beside the score, never a change to what the score is calculated from:
 * the attendance days and leave requests stay exactly as recorded, and the score reads this
 * table on the way out. Deleting the row is how an adjustment is reset.
 *
 * One row per person, score, month and criterion -- the unique key is what makes "the
 * adjustment" singular, so there is never a question of which of two applies. The history of
 * changes to a row lives in `audit_logs`, like every other administrative change.
 */
@Entity({ name: 'score_adjustments' })
@Index('uq_score_adjustment', ['userId', 'scoreType', 'month', 'criterion'], { unique: true })
// The workforce list asks for every adjustment in one month of one score.
@Index('idx_score_adjustment_month', ['scoreType', 'month'])
@Check('chk_score_adjustment_month', `"month" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'`)
// The criterion must be one the score actually has. Listed here as well as in the service, so
// no route in or out of the application can store an adjustment nothing would ever read.
@Check(
  'chk_score_adjustment_criterion',
  `("score_type" = 'ATTENDANCE' AND "criterion" IN ('EXCESS_LATE', 'UNAUTHORIZED_ABSENCE')) OR ("score_type" = 'LEAVE' AND "criterion" IN ('OUT_OF_POLICY_REQUEST', 'MISSING_HANDOVER', 'UNAPPROVED_LEAVE'))`,
)
@Check(
  'chk_score_adjustment_counts',
  '("original_count" IS NULL OR "original_count" >= 0) AND ("adjusted_count" IS NULL OR ("adjusted_count" >= 0 AND "adjusted_count" <= 100))',
)
@Check(
  'chk_score_adjustment_deductions',
  '"original_deduction" >= 0 AND "adjusted_deduction" >= 0 AND "adjusted_deduction" <= 100',
)
export class ScoreAdjustmentEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid' })
  userId!: string;

  @ManyToOne(() => UserEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user?: UserEntity;

  @Column({ type: 'enum', enum: SCORE_TYPE_VALUES, enumName: 'score_adjustments_score_type_enum' })
  scoreType!: ScoreType;

  /** `YYYY-MM`, the month the score belongs to. An adjustment never reaches another. */
  @Column({ type: 'varchar', length: 7 })
  month!: string;

  @Column({ type: 'varchar', length: 40 })
  criterion!: ScoreCriterion;

  /**
   * What the calculation deducted for this criterion when the adjustment was last saved.
   *
   * A snapshot for the record, not an input: the score always recalculates the live figure,
   * so a correction to the underlying data still shows. This is what answers "what was it
   * before somebody changed it".
   */
  @Column({ type: 'integer' })
  originalDeduction!: number;

  /** The deduction the score now subtracts for this criterion, in points. */
  @Column({ type: 'integer' })
  adjustedDeduction!: number;

  /**
   * What the records counted -- absences, late arrivals past the allowance, requests --
   * when the adjustment was last saved. Null on adjustments made before counts could be.
   */
  @Column({ type: 'integer', nullable: true })
  originalCount!: number | null;

  /** The count an administrator set. Null when they changed only the points. */
  @Column({ type: 'integer', nullable: true })
  adjustedCount!: number | null;

  @Column({ type: 'varchar', length: 300 })
  reason!: string;

  @Column({ type: 'uuid', nullable: true })
  adjustedById!: string | null;

  @ManyToOne(() => UserEntity, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'adjusted_by_id' })
  adjustedBy?: UserEntity | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt!: Date;
}
