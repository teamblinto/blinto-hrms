import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

import { ATTENDANCE_SOURCE_VALUES, AttendanceSource } from '../enums';
import { AttendanceRecordEntity } from './attendance-record.entity';
import { UserEntity } from './user.entity';

/**
 * One clock-in paired with its clock-out. `endedAt` is null while the session is open.
 *
 * This is what makes presence a fact rather than a guess: an employee is clocked in
 * exactly when they have a session with no `endedAt`. Closing the browser writes nothing,
 * so it cannot end a session -- only an explicit clock-out or an HR correction can.
 *
 * A partial unique index on `(user_id) WHERE ended_at IS NULL`, added by the migration,
 * makes a second concurrent clock-in impossible at the database level rather than relying
 * on the client disabling a button.
 */
@Entity({ name: 'attendance_sessions' })
@Index(['attendanceRecordId'])
@Index(['userId', 'startedAt'])
// At most one open session per user. This is the whole double-clock-in defence: two
// concurrent requests cannot both insert, whatever the application does.
@Index('uq_attendance_session_open_per_user', ['userId'], {
  unique: true,
  where: '"ended_at" IS NULL',
})
@Check('chk_attendance_session_order', '"ended_at" IS NULL OR "ended_at" >= "started_at"')
export class AttendanceSessionEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid' })
  attendanceRecordId!: string;

  @Column({ type: 'uuid' })
  userId!: string;

  @Column({ type: 'timestamptz' })
  startedAt!: Date;

  @Column({ type: 'timestamptz', nullable: true })
  endedAt!: Date | null;

  @Column({
    type: 'enum',
    enum: ATTENDANCE_SOURCE_VALUES,
    enumName: 'attendance_source_enum',
    default: AttendanceSource.WEB,
  })
  startedSource!: AttendanceSource;

  @Column({
    type: 'enum',
    enum: ATTENDANCE_SOURCE_VALUES,
    enumName: 'attendance_source_enum',
    nullable: true,
  })
  endedSource!: AttendanceSource | null;

  /** Set when HR opened or closed the session on someone else's behalf. */
  @Column({ type: 'uuid', nullable: true })
  startedById!: string | null;

  @Column({ type: 'uuid', nullable: true })
  endedById!: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt!: Date;

  @ManyToOne(() => AttendanceRecordEntity, (record) => record.sessions, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'attendance_record_id' })
  attendanceRecord!: AttendanceRecordEntity;

  @ManyToOne(() => UserEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user!: UserEntity;
}
