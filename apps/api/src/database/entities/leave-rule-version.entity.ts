import type { LeaveRules } from '@repo/types';
import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm';

/** SPEC §1.12. Current rules = highest version; saving always inserts a new row. */
@Entity({ name: 'leave_rule_versions' })
export class LeaveRuleVersionEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'int', unique: true })
  version!: number;

  /** Versions from before January 2027 also hold `entitlement` and `sickFree`, now unused. */
  @Column({ type: 'jsonb' })
  rules!: LeaveRules;

  @Column({ type: 'jsonb' })
  notes!: string[];

  @Column({ type: 'uuid', nullable: true })
  createdById!: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;
}
