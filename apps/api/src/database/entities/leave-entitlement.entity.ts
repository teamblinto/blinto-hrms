import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  Unique,
  UpdateDateColumn,
} from 'typeorm';

import { LEAVE_ROUNDING_POLICY_VALUES, type LeaveRoundingPolicy } from '../enums';
import { LeaveTypeEntity } from './leave-type.entity';
import { UserEntity } from './user.entity';

/**
 * How one employee's entitlement for one leave type in one year was arrived at.
 *
 * The entitlement itself lives on `leave_balances` with everything else that moves a balance;
 * this is the working, kept so the number can be explained rather than merely asserted. "You
 * have 9 days" is not something an employee can check, and the first question anybody asks
 * about a prorated figure is why it is not the full one.
 *
 * Every input is stored beside the answer, including the two that can change underneath it --
 * the cycle length and the rounding policy. A figure computed under a 14-day cycle stays
 * explainable after somebody moves the cycle to 12, which is what makes last year's
 * entitlement auditable rather than merely historical.
 *
 * Replaces the accrual progress table, and the difference is the model rather than the
 * columns. That counted working days as they elapsed and handed over a day each time the
 * total crossed a multiple of the cycle. This computes the whole year at once from the days
 * somebody is eligible for -- which is what makes a mid-year joiner's share prorated instead
 * of merely late, and what lets the next January grant a full year on the first of the month.
 */
@Entity({ name: 'leave_entitlements' })
@Unique('uq_leave_entitlement', ['userId', 'leaveTypeId', 'leaveYear'])
@Index(['userId', 'leaveYear'])
export class LeaveEntitlementEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid' })
  userId!: string;

  @Column({ type: 'uuid' })
  leaveTypeId!: string;

  @Column({ type: 'int' })
  leaveYear!: number;

  /**
   * The first day this employee could earn against, or null when they were not eligible at
   * any point in the year.
   *
   * Null is a real answer rather than missing data: an intern on a type that earns no annual
   * leave, and a probationer whose probation runs past 31 December, both belong here with a
   * zero entitlement and a reason.
   */
  @Column({ type: 'date', nullable: true })
  eligibilityStartDate!: string | null;

  /** Office working days between the eligibility start and the end of the leave year. */
  @Column({ type: 'int', default: 0 })
  eligibleWorkingDays!: number;

  /** The cycle in force when this was computed, frozen so the arithmetic stays checkable. */
  @Column({ type: 'int' })
  cycleWorkingDays!: number;

  /** The rounding in force when this was computed, frozen for the same reason. */
  @Column({
    type: 'enum',
    enum: LEAVE_ROUNDING_POLICY_VALUES,
    enumName: 'leave_rounding_policy_enum',
  })
  roundingPolicy!: LeaveRoundingPolicy;

  /** The result: eligible working days over the cycle, rounded. */
  @Column({ type: 'numeric', precision: 5, scale: 2, default: 0 })
  entitledDays!: string;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt!: Date;

  @ManyToOne(() => UserEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user!: UserEntity;

  @ManyToOne(() => LeaveTypeEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'leave_type_id' })
  leaveType!: LeaveTypeEntity;
}
