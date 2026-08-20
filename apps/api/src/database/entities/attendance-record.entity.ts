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
  Unique,
  UpdateDateColumn,
} from 'typeorm';

import { ATTENDANCE_STATUS_VALUES, type AttendanceStatus } from '../enums';
import { AttendancePolicyVersionEntity } from './attendance-policy-version.entity';
import { AttendanceSessionEntity } from './attendance-session.entity';
import { UserEntity } from './user.entity';

/**
 * One row per employee per business date: the day's summary.
 *
 * `attendanceDate` is the organisation's local date, derived from the configured
 * timezone rather than from UTC, so a clock-in just after midnight in Dhaka does not
 * land on the previous day.
 *
 * The classification is decided from the *first* clock-in and never revised by later
 * ones, and `policyVersionId` records the rules it was judged against so that changing
 * the policy later cannot rewrite what already happened.
 */
@Entity({ name: 'attendance_records' })
@Check('chk_attendance_work_seconds', '"total_work_seconds" >= 0')
@Unique(['userId', 'attendanceDate'])
@Index(['attendanceDate'])
export class AttendanceRecordEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid' })
  userId!: string;

  @Column({ type: 'date' })
  attendanceDate!: string;

  @Column({ type: 'timestamptz', nullable: true })
  firstClockInAt!: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  lastClockOutAt!: Date | null;

  @Column({
    type: 'enum',
    enum: ATTENDANCE_STATUS_VALUES,
    enumName: 'attendance_status_enum',
    nullable: true,
  })
  attendanceStatus!: AttendanceStatus | null;

  /**
   * Summed from completed sessions, not `lastClockOutAt - firstClockInAt`, so that time
   * between a clock-out and the next clock-in is not counted as worked.
   */
  @Column({ type: 'int', default: 0 })
  totalWorkSeconds!: number;

  @Column({ type: 'uuid', nullable: true })
  policyVersionId!: string | null;

  /**
   * Set when the day needs a human to look at it -- currently when a session was left
   * open past its business date and the system closed it so the employee could clock in
   * again. The recorded clock-out is a guess until HR confirms or corrects it.
   */
  @Column({ type: 'boolean', default: false })
  requiresReview!: boolean;

  /** Free text left by HR when correcting the day. */
  @Column({ type: 'text', nullable: true })
  note!: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt!: Date;

  @ManyToOne(() => UserEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user!: UserEntity;

  @ManyToOne(() => AttendancePolicyVersionEntity, { onDelete: 'SET NULL' })
  @JoinColumn({ name: 'policy_version_id' })
  policyVersion!: AttendancePolicyVersionEntity | null;

  @OneToMany(() => AttendanceSessionEntity, (session) => session.attendanceRecord)
  sessions!: AttendanceSessionEntity[];
}
