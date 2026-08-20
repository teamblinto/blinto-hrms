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
} from 'typeorm';

import { AttendancePolicyBreakEntity } from './attendance-policy-break.entity';
import { AttendancePolicyEntity } from './attendance-policy.entity';

/**
 * An immutable snapshot of the attendance rules that applied over a date range.
 *
 * Editing a policy writes a new version and closes the previous one, and every
 * attendance record stores the version it was judged against. That is what stops a
 * change made in September from silently reclassifying August as late.
 *
 * All time-varying rules belong here, including the shift start: if the working day
 * moves, history has to keep the hours it was actually measured against.
 */
@Entity({ name: 'attendance_policy_versions' })
@Check('chk_policy_version_range', '"effective_to" IS NULL OR "effective_to" >= "effective_from"')
@Unique(['policyId', 'version'])
@Index(['policyId', 'effectiveFrom'])
export class AttendancePolicyVersionEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid' })
  policyId!: string;

  @Column({ type: 'int' })
  version!: number;

  @Column({ type: 'date' })
  effectiveFrom!: string;

  /** Null while this is the version currently in force. */
  @Column({ type: 'date', nullable: true })
  effectiveTo!: string | null;

  /** Displayed to employees as "Shift start at: 08:30 am". */
  @Column({ type: 'time' })
  workStartTime!: string;

  @Column({ type: 'time' })
  workEndTime!: string;

  /** First clock-in at or before this counts as ON_TIME. */
  @Column({ type: 'time' })
  onTimeUntil!: string;

  /** After `onTimeUntil` and at or before this counts as BUFFER; later is LATE. */
  @Column({ type: 'time' })
  bufferUntil!: string;

  /**
   * ISO weekdays that are working days, 1 = Monday through 7 = Sunday.
   *
   * Kept here rather than in a separate work-schedule table because the weekend is an
   * attendance rule that has to version alongside the rest: leave day counting and
   * absence detection both read it, and both must stay stable for past dates.
   */
  @Column({ type: 'smallint', array: true, default: () => "'{1,2,3,4,5}'" })
  workingDays!: number[];

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;

  @ManyToOne(() => AttendancePolicyEntity, (policy) => policy.versions, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'policy_id' })
  policy!: AttendancePolicyEntity;

  /** Lunch, breakfast, and any other scheduled break, in start-time order. */
  @OneToMany(() => AttendancePolicyBreakEntity, (item) => item.policyVersion)
  breaks!: AttendancePolicyBreakEntity[];
}
