import {
  Check,
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  Unique,
} from 'typeorm';

import { NON_WORKING_REASON_VALUES, type NonWorkingReason } from '../enums';
import { LeaveRequestEntity } from './leave-request.entity';

/**
 * Every calendar date covered by a request, including the ones that were not charged.
 *
 * Storing the excluded days alongside the reason they were excluded is what makes the
 * day count explainable: a request spanning 1-7 July that cost five days can show
 * exactly which two were a weekend or a holiday. It also lets the calendar render a
 * leave span without recomputing the working calendar, and leaves room for half days
 * through `dayFraction` without a schema change.
 *
 * This is why the day count is never `endDate - startDate + 1`.
 */
@Entity({ name: 'leave_request_days' })
@Check('chk_leave_day_fraction', '"day_fraction" >= 0 AND "day_fraction" <= 1')
@Unique(['leaveRequestId', 'leaveDate'])
@Index(['leaveDate'])
export class LeaveRequestDayEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid' })
  leaveRequestId!: string;

  @Column({ type: 'date' })
  leaveDate!: string;

  /** 1 for a full day, 0.5 for a half day, 0 for a weekend or holiday. */
  @Column({ type: 'numeric', precision: 3, scale: 2, default: 1 })
  dayFraction!: string;

  /** Populated only when `dayFraction` is zero. */
  @Column({
    type: 'enum',
    enum: NON_WORKING_REASON_VALUES,
    enumName: 'non_working_reason_enum',
    nullable: true,
  })
  nonWorkingReason!: NonWorkingReason | null;

  @ManyToOne(() => LeaveRequestEntity, (request) => request.days, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'leave_request_id' })
  leaveRequest!: LeaveRequestEntity;
}
