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
 *
 * `used` counts the approved requests *and* {@link openingUsedDays}, which is leave taken
 * before this system existed and which no request describes.
 */
@Entity({ name: 'leave_balances' })
@Check('chk_leave_balance_allocated', '"allocated_days" >= 0 AND "carried_forward_days" >= 0')
@Check('chk_leave_balance_opening_used', '"opening_used_days" >= 0')
@Check(
  'chk_leave_balance_manual_allocated',
  '"manual_allocated_days" IS NULL OR "manual_allocated_days" >= 0',
)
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

  /**
   * What the accrual has credited, for a leave type that is *earned*.
   *
   * Written by the entitlement service alone. A type that is simply granted takes its
   * allowance from the leave type -- `default_days`, or `probation_default_days` for somebody
   * still qualifying -- and never reads this column, because nothing sets a per-employee
   * allocation for one. A figure that differs for one person is an adjustment, which lives in
   * the transaction ledger.
   *
   * Worth stating because the zero here is not an allowance of nothing: a row can exist for
   * another reason entirely, such as recording leave taken before this system, and reading
   * its zero as the allocation is what once made five days with one already taken report
   * minus one left.
   */
  @Column({ type: 'numeric', precision: 5, scale: 2, default: 0 })
  allocatedDays!: string;

  /**
   * An allowance set by hand for this employee, overriding whatever rule would apply.
   *
   * Every other allowance here is derived: a granted type's comes from the leave type, an
   * earned type's from the accrual. Neither can express "this person gets twenty days", which
   * is a real decision an organisation makes -- a negotiated contract, a long-service
   * allowance, somebody kept on different terms. Administrators only.
   *
   * Null rather than zero for "nobody has set one", which is what lets zero mean an allowance
   * of no days. Collapsing the two is the mistake that once made a balance row written for
   * another reason entirely wipe out a five-day allowance.
   *
   * Kept apart from {@link allocatedDays} because that column belongs to the accrual, which
   * rewrites it on every pass and would erase anything set here.
   */
  @Column({ type: 'numeric', precision: 5, scale: 2, nullable: true })
  manualAllocatedDays!: string | null;

  @Column({ type: 'numeric', precision: 5, scale: 2, default: 0 })
  carriedForwardDays!: string;

  /**
   * Leave already taken before this system was keeping the record.
   *
   * An organisation adopting the software mid-year has staff who have taken leave that no
   * request here describes, and the balance has to account for it or everybody starts the
   * year with more days than they have.
   *
   * It cannot be expressed as leave requests: there are none, and inventing them would put
   * fabricated rows into a history that people read and audit. It is also not an entitlement
   * adjustment, which is the neighbouring field an administrator might reach for -- an
   * adjustment says "you are owed two more days", and this says "you have already had five".
   * Both move the remaining figure and only one of them is a statement about the past.
   *
   * Entered by an administrator alone, and deliberately not by HR: it silently reduces
   * somebody's remaining leave, cannot be derived from anything, and is the kind of number
   * that should be answerable to one desk.
   */
  @Column({ type: 'numeric', precision: 5, scale: 2, default: 0 })
  openingUsedDays!: string;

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
