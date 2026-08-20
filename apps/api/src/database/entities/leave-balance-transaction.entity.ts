import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';

import { LEAVE_TRANSACTION_TYPE_VALUES, type LeaveTransactionType } from '../enums';
import { LeaveTypeEntity } from './leave-type.entity';
import { UserEntity } from './user.entity';

/**
 * Append-only ledger of every change to a leave balance.
 *
 * Signed amounts: an allocation or a reversal is positive, a reservation or a use is
 * negative. Recording the movement rather than overwriting a number means an incorrect
 * balance can always be traced to the operation that caused it, and a botched approval
 * can be reversed without guessing at the previous value.
 */
@Entity({ name: 'leave_balance_transactions' })
@Index(['userId', 'leaveTypeId', 'leaveYear'])
@Index(['leaveRequestId'])
export class LeaveBalanceTransactionEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid' })
  userId!: string;

  @Column({ type: 'uuid' })
  leaveTypeId!: string;

  @Column({ type: 'int' })
  leaveYear!: number;

  /** Null for allocations and manual adjustments not tied to a request. */
  @Column({ type: 'uuid', nullable: true })
  leaveRequestId!: string | null;

  @Column({
    type: 'enum',
    enum: LEAVE_TRANSACTION_TYPE_VALUES,
    enumName: 'leave_transaction_type_enum',
  })
  transactionType!: LeaveTransactionType;

  /** Signed: positive adds to the balance, negative consumes it. */
  @Column({ type: 'numeric', precision: 6, scale: 2 })
  amount!: string;

  @Column({ type: 'text', nullable: true })
  description!: string | null;

  @Column({ type: 'uuid', nullable: true })
  createdById!: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;

  @ManyToOne(() => UserEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user!: UserEntity;

  @ManyToOne(() => LeaveTypeEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'leave_type_id' })
  leaveType!: LeaveTypeEntity;
}
