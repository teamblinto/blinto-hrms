import type { EmploymentType } from '@repo/types';
import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm';

/** SPEC §1.13. The "Changes" log of the leave rules page. */
@Entity({ name: 'leave_rule_changes' })
export class LeaveRuleChangeEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid' })
  versionId!: string;

  @Column({ type: 'varchar', length: 80 })
  rule!: string;

  @Column({ type: 'text' })
  beforeText!: string;

  @Column({ type: 'text' })
  afterText!: string;

  @Column({ type: 'varchar', length: 12, nullable: true })
  employmentType!: EmploymentType | null;

  /** The leave category this line is about; null = a rule. */
  @Column({ type: 'varchar', length: 20, nullable: true })
  categoryCode!: string | null;

  @Column({ type: 'boolean' })
  isNote!: boolean;

  @Column({ type: 'uuid', nullable: true })
  changedById!: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  changedAt!: Date;
}
