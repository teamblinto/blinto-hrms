import {
  Check,
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';

import { AttendancePolicyVersionEntity } from './attendance-policy-version.entity';

/**
 * One named slot in the working day: breakfast, lunch, a game hour, a prayer break.
 *
 * A name and two times, and deliberately nothing else. HR creates the type and sets the
 * time; anything further -- whether it counts as paid, whether it is mandatory -- would be a
 * field the application does not act on, and a stored flag nothing reads is worse than no
 * flag at all because it looks like it means something.
 *
 * A table rather than a fixed set of `lunch_start`/`lunch_end` columns, because which slots
 * an organisation observes differs between organisations and changes over time. Adding a
 * fourth slot here is a row; as columns it would be a migration, and a schema that needs a
 * migration to add a tea break is the wrong schema.
 *
 * Attached to the policy *version*, not the policy, for the same reason the shift times are:
 * every attendance record stores the version it was judged against, so a break moved in
 * September must not change what the working day looked like in August. Changing the policy
 * writes a new version and copies its breaks forward.
 */
@Entity({ name: 'attendance_policy_breaks' })
@Check('chk_policy_break_range', '"end_time" > "start_time"')
@Index(['policyVersionId', 'startTime'])
export class AttendancePolicyBreakEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid' })
  policyVersionId!: string;

  /**
   * Shown to employees as written, e.g. "Lunch". Free text rather than an enum: an enum
   * would put "Tea break" behind a migration, and nothing branches on the value.
   */
  @Column({ type: 'varchar', length: 60 })
  name!: string;

  @Column({ type: 'time' })
  startTime!: string;

  @Column({ type: 'time' })
  endTime!: string;

  @Column({ type: 'int', default: 0 })
  displayOrder!: number;

  @ManyToOne(() => AttendancePolicyVersionEntity, (version) => version.breaks, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'policy_version_id' })
  policyVersion!: AttendancePolicyVersionEntity;
}
