import type { AwardName } from '@repo/types';
import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';

/** SPEC §1.11. Stored when a month closes; unique per (user, month). */
@Entity({ name: 'monthly_awards' })
export class MonthlyAwardEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid' })
  userId!: string;

  @Column({ type: 'char', length: 7 })
  month!: string;

  @Column({ type: 'varchar', length: 20 })
  award!: AwardName;

  @Column({ type: 'smallint' })
  lateCount!: number;

  @Column({ type: 'smallint' })
  lateLimit!: number;

  @Column({ type: 'smallint' })
  workingDays!: number;

  @Column({ type: 'smallint' })
  daysAttended!: number;

  @Column({ type: 'timestamptz' })
  closedAt!: Date;
}
