import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

import { UserEntity } from './user.entity';

export type ClockSource = 'WEB' | 'CORRECTION' | 'V1';

/** SPEC §1.8. One row per person per day: one clock-in, one clock-out. */
@Entity({ name: 'attendance_records' })
export class AttendanceRecordEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid' })
  userId!: string;

  @Column({ type: 'date' })
  attendanceDate!: string;

  @Column({ name: 'first_clock_in_at', type: 'timestamptz', nullable: true })
  clockInAt!: Date | null;

  @Column({ name: 'last_clock_out_at', type: 'timestamptz', nullable: true })
  clockOutAt!: Date | null;

  @Column({ type: 'varchar', length: 12, default: 'WEB' })
  clockInSource!: ClockSource;

  @Column({ type: 'varchar', length: 12, nullable: true })
  clockOutSource!: ClockSource | null;

  @Column({ type: 'text', nullable: true })
  note!: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt!: Date;

  @ManyToOne(() => UserEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user?: UserEntity;
}
