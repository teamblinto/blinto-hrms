import type { Permission } from '@repo/types';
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
 * A standing credential for another system.
 *
 * Only the SHA-256 of the secret is kept, so a copy of this table cannot be turned back into
 * a usable key, and the guard looks a presented key up by hashing it and matching the digest.
 * `key_prefix` is the handful of characters the settings screen shows so that whoever holds
 * a key can tell which row it is; it is not enough to reconstruct anything.
 *
 * Revocation is a timestamp rather than a delete: a key that was live for six months and then
 * cut off is a fact the audit trail should still be able to point at.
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

  /**
   * What the key may do, as a subset of `API_KEY_PERMISSIONS`.
   *
   * An array column rather than a join table because the list is short, read on every
   * authenticated request, and never queried by permission.
   */
  @Column({ type: 'varchar', length: 64, array: true, default: () => "'{}'" })
  permissions!: Permission[];

  @Column({ type: 'uuid', nullable: true })
  createdById!: string | null;

  @ManyToOne(() => UserEntity, { onDelete: 'SET NULL' })
  @JoinColumn({ name: 'created_by_id' })
  createdBy!: UserEntity | null;

  @Column({ type: 'timestamptz', nullable: true })
  lastUsedAt!: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  expiresAt!: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  revokedAt!: Date | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;
}
