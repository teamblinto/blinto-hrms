import type { MonthKey, WarningEventKind, WarningStatus } from '@repo/types';
import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm';

/** A formal warning for late arrivals in one month. */
@Entity({ name: 'attendance_warnings' })
export class AttendanceWarningEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid' })
  userId!: string;

  @Column({ type: 'varchar', length: 7 })
  month!: MonthKey;

  /** Late days in the month when HR issued it. */
  @Column({ type: 'int' })
  lateDays!: number;

  @Column({ type: 'varchar', length: 10, default: 'ISSUED' })
  status!: WarningStatus;

  @Column({ type: 'date' })
  issuedOn!: string;

  @Column({ type: 'date', nullable: true })
  decidedOn!: string | null;

  /** The employee read the decision. */
  @Column({ type: 'timestamptz', nullable: true })
  acknowledgedAt!: Date | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;
}

/** Every step of a warning, with who did it and what they wrote. */
@Entity({ name: 'attendance_warning_events' })
export class AttendanceWarningEventEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid' })
  warningId!: string;

  @Column({ type: 'varchar', length: 10 })
  kind!: WarningEventKind;

  @Column({ type: 'varchar', length: 1000, default: '' })
  text!: string;

  @Column({ type: 'uuid', nullable: true })
  byId!: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  at!: Date;
}
