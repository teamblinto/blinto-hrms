import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

/**
 * Append-only record of privileged actions.
 *
 * HR users and administrators can correct attendance, approve leave, and adjust balances
 * on behalf of other people, so every such action records who performed it and what
 * changed. `actorUserId` is deliberately not a foreign key: the log has to outlive the
 * account that wrote it.
 */
@Entity({ name: 'audit_logs' })
@Index(['entityType', 'entityId'])
@Index(['actorUserId', 'createdAt'])
export class AuditLogEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid', nullable: true })
  actorUserId!: string | null;

  /** Verb-shaped constant, for example `LEAVE_APPROVED`. */
  @Column({ type: 'varchar', length: 60 })
  action!: string;

  @Column({ type: 'varchar', length: 60 })
  entityType!: string;

  @Column({ type: 'uuid', nullable: true })
  entityId!: string | null;

  @Column({ type: 'jsonb', nullable: true })
  oldValues!: Record<string, unknown> | null;

  @Column({ type: 'jsonb', nullable: true })
  newValues!: Record<string, unknown> | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;
}
