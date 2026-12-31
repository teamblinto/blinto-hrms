import type { EmploymentType, LeaveCategory } from '@repo/types';
import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm';

/** Only the values that change, so changes made meanwhile to other values stay. */
export type ScheduledPayload =
  | { fields: Record<string, number>; notes: string[] | null }
  | { code: string | null; values: Partial<Omit<LeaveCategory, 'code' | 'core' | 'active'>> };

/** A rule or category change waiting for its date. */
@Entity({ name: 'leave_scheduled_changes' })
export class LeaveScheduledChangeEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'varchar', length: 10 })
  kind!: 'RULES' | 'CATEGORY';

  @Column({ type: 'jsonb' })
  payload!: ScheduledPayload;

  @Column({ type: 'varchar', length: 1000 })
  text!: string;

  /** Who it affects; null = everyone. */
  @Column({ type: 'varchar', length: 12, nullable: true })
  employmentType!: EmploymentType | null;

  @Column({ type: 'date' })
  startsOn!: string;

  @Column({ type: 'uuid', nullable: true })
  setById!: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  setAt!: Date;

  @Column({ type: 'timestamptz', nullable: true })
  appliedAt!: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  removedAt!: Date | null;
}
