import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';

import { UserEntity } from './user.entity';

/**
 * A day a manager has said was an unauthorised absence.
 *
 * Its own table rather than a flag on `attendance_records`, because the two describe
 * different things: a record is what the clock saw, and this is a judgement somebody made
 * about a day the clock saw nothing on. A missing clock-in is not, on its own, an absence --
 * it is as often a forgotten badge or a day worked from home -- so the score no longer reads
 * one as twenty points. It reads this row, which exists only because the employee's manager
 * looked at the day and said so.
 */
@Entity({ name: 'attendance_absences' })
@Index('uq_attendance_absence_user_date', ['userId', 'absenceDate'], { unique: true })
export class AttendanceAbsenceEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid' })
  userId!: string;

  @Column({ type: 'date' })
  absenceDate!: string;

  /** The manager who marked it. Null only if their account was since removed. */
  @Column({ type: 'uuid', nullable: true })
  markedById!: string | null;

  /** Why, in the manager's words. Optional. */
  @Column({ type: 'varchar', length: 200, nullable: true })
  note!: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;

  @ManyToOne(() => UserEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user!: UserEntity;

  @ManyToOne(() => UserEntity, { onDelete: 'SET NULL' })
  @JoinColumn({ name: 'marked_by_id' })
  markedBy!: UserEntity | null;
}
