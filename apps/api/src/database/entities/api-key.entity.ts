import type { ApiKeyScope } from '@repo/types';
import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

/**
 * A standing credential for another system. Only the SHA-256 of the secret is stored; keys are
 * created and revoked by script (`scripts/create-api-key.ts`, `scripts/revoke-api-key.ts`).
 */
@Entity({ name: 'api_keys' })
@Index('uq_api_keys_hash', ['keyHash'], { unique: true })
@Index('idx_api_keys_created_at', ['createdAt'])
export class ApiKeyEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'varchar', length: 100 })
  name!: string;

  @Column({ type: 'varchar', length: 16 })
  keyPrefix!: string;

  @Column({ type: 'varchar', length: 64 })
  keyHash!: string;

  /** The V1 column `permissions`; holds `ApiKeyScope` strings. */
  @Column({
    name: 'permissions',
    type: 'varchar',
    length: 64,
    array: true,
    default: () => "'{}'",
  })
  scopes!: ApiKeyScope[];

  @Column({ type: 'uuid', nullable: true })
  createdById!: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  lastUsedAt!: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  expiresAt!: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  revokedAt!: Date | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;
}
