import {
  Check,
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

import { LeaveTypeEntity } from './leave-type.entity';
import { UserEntity } from './user.entity';

/**
 * A user's entitlement for one leave type in one leave year (1 January - 31 December).
 *
 * Deliberately holds only what was *granted*. Days used and days reserved by pending
 * requests are summed from {@link LeaveBalanceTransactionEntity} instead of being cached
 * here, so there is exactly one source of truth and no possibility of a stored counter
 * drifting away from the ledger that explains it.
 *
 *     available = allocatedDays + carriedForwardDays + adjustments - used - reserved
 */
@Entity({ name: 'leave_balances' })
@Check('chk_leave_balance_allocated', '"allocated_days" >= 0 AND "carried_forward_days" >= 0')
@Unique(['userId', 'leaveTypeId', 'leaveYear'])
@Index(['userId', 'leaveYear'])
export class LeaveBalanceEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid' })
  userId!: string;

  @Column({ type: 'uuid' })
  leaveTypeId!: string;

  @Column({ type: 'int' })
  leaveYear!: number;

  @Column({ type: 'numeric', precision: 5, scale: 2, default: 0 })
  allocatedDays!: string;

  @Column({ type: 'numeric', precision: 5, scale: 2, default: 0 })
  carriedForwardDays!: string;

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
}
