import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

import {
  LEAVE_REQUEST_STATUS_VALUES,
  LEAVE_URGENCY_VALUES,
  LeaveRequestStatus,
  LeaveUrgency,
} from '../enums';
import { LeaveRequestDayEntity } from './leave-request-day.entity';
import { LeaveTypeEntity } from './leave-type.entity';
import { UserEntity } from './user.entity';

/**
 * One application for leave.
 *
 * There is no assigned approver: any HR user or administrator may act on a pending
 * request, so the reviewer is only known once a decision is made. A single `reviewedAt`
 * rather than separate approved and rejected timestamps makes the contradictory state of
 * both being set unrepresentable.
 *
 * `startDate` and `endDate` are the calendar span the employee asked for, while
 * `requestedDays` counts only the working days inside it, which is why the interface can
 * say "5 Days (July 01 - July 07)". The individual dates live in
 * {@link LeaveRequestDayEntity}.
 */
@Entity({ name: 'leave_requests' })
@Check('chk_leave_request_range', '"end_date" >= "start_date"')
@Check('chk_leave_request_days', '"requested_days" >= 0')
@Index(['userId', 'status'])
@Index(['status'])
@Index(['startDate', 'endDate'])
export class LeaveRequestEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid' })
  userId!: string;

  @Column({ type: 'uuid' })
  leaveTypeId!: string;

  /**
   * The leave year the days are charged to.
   *
   * A single value is enough because a request may not span two leave years: one that
   * would, such as 28 December to 3 January, is refused and filed as two requests. That
   * keeps every request chargeable to exactly one balance, which is what makes a balance
   * reconstructable from the ledger without splitting requests across years.
   */
  @Column({ type: 'int' })
  leaveYear!: number;

  @Column({ type: 'date' })
  startDate!: string;

  @Column({ type: 'date' })
  endDate!: string;

  /** Sum of the day fractions actually charged against the balance. */
  @Column({ type: 'numeric', precision: 5, scale: 2 })
  requestedDays!: string;

  /**
   * Both values follow the same approval path; urgency only decides how prominently the
   * request is surfaced in the HR queue.
   */
  @Column({
    type: 'enum',
    enum: LEAVE_URGENCY_VALUES,
    enumName: 'leave_urgency_enum',
    default: LeaveUrgency.REGULAR,
  })
  urgency!: LeaveUrgency;

  @Column({ type: 'text' })
  reason!: string;

  @Column({
    type: 'enum',
    enum: LEAVE_REQUEST_STATUS_VALUES,
    enumName: 'leave_request_status_enum',
    default: LeaveRequestStatus.DRAFT,
  })
  status!: LeaveRequestStatus;

  /** Set when the draft is submitted, which is when the balance is reserved. */
  @Column({ type: 'timestamptz', nullable: true })
  appliedAt!: Date | null;

  @Column({ type: 'uuid', nullable: true })
  reviewedById!: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  reviewedAt!: Date | null;

  /** Optional when approving, required when rejecting. Matches the 200-character field. */
  @Column({ type: 'varchar', length: 200, nullable: true })
  reviewComment!: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  cancelledAt!: Date | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt!: Date;

  @ManyToOne(() => UserEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user!: UserEntity;

  @ManyToOne(() => LeaveTypeEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'leave_type_id' })
  leaveType!: LeaveTypeEntity;

  @ManyToOne(() => UserEntity, { onDelete: 'SET NULL' })
  @JoinColumn({ name: 'reviewed_by_id' })
  reviewedBy!: UserEntity | null;

  @OneToMany(() => LeaveRequestDayEntity, (day) => day.leaveRequest)
  days!: LeaveRequestDayEntity[];
}
