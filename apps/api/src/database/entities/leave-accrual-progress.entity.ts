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
 * How far the accrual job has counted for one employee, one accruing leave type, one leave
 * year.
 *
 * This is the one stored counter in the schema, and it is worth saying why, because
 * everything else here is derived. Earned leave could be computed on every read as
 * `floor(workingDaysSince(start) / rate)` and would then need no table at all -- except
 * that accrual pauses while an account is suspended, and `users.status` records only the
 * *current* state. Nothing says which dates somebody was suspended on, so a recomputation
 * would hand back every suspended day the moment the account was switched back on, which is
 * the opposite of pausing. Suspension windows could be reconstructed from `audit_logs`, but
 * those rows are prunable and no row at all exists for a suspension that predates this
 * feature -- an entitlement resting on that is a wrong number nobody can explain.
 *
 * So the count moves forward one day at a time instead, and skips the days it should not
 * count. {@link lastCountedDate} makes that idempotent and self-healing: a night the job
 * did not run is simply picked up by the next one, and running it twice counts nothing
 * twice.
 */
@Entity({ name: 'leave_accrual_progress' })
@Check('chk_leave_accrual_counts', '"counted_working_days" >= 0 AND "credited_days" >= 0')
@Unique('uq_leave_accrual_progress', ['userId', 'leaveTypeId', 'leaveYear'])
@Index(['userId', 'leaveYear'])
export class LeaveAccrualProgressEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid' })
  userId!: string;

  @Column({ type: 'uuid' })
  leaveTypeId!: string;

  @Column({ type: 'int' })
  leaveYear!: number;

  /**
   * Where counting began: the joining date in the year somebody joined, the leave-year
   * start in every year after.
   *
   * Stored rather than recomputed each run so that a correction to `users.joined_on` is
   * *noticed*. When the two disagree the job resets the count and recounts from the new
   * date; without this column a joining date fixed in March would never be applied,
   * because {@link lastCountedDate} has already moved past it.
   */
  @Column({ type: 'date' })
  countingFrom!: string;

  /**
   * Last date included in {@link countedWorkingDays}. Null before the first run.
   *
   * The job resumes from the day after this, which is what stops a second run on the same
   * day counting anything twice.
   */
  @Column({ type: 'date', nullable: true })
  lastCountedDate!: string | null;

  /** Office working days counted so far, suspended days excluded. */
  @Column({ type: 'int', default: 0 })
  countedWorkingDays!: number;

  /**
   * Days already written to the ledger for this leave year.
   *
   * The job credits `floor(counted / rate) - creditedDays`, floored at zero, rather than
   * deriving the whole figure again. That is what makes a change to the rate safe: raising
   * it from 18 to 25 slows what comes next and never reclaims a day somebody has already
   * been given -- or worse, already booked leave against.
   */
  @Column({ type: 'int', default: 0 })
  creditedDays!: number;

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
