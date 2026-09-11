import type { Permission } from '@repo/types';
import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  Unique,
  UpdateDateColumn,
} from 'typeorm';

import { UserEntity } from './user.entity';

/**
 * One exception to what a person's role would give them.
 *
 * A role is a starting bundle. This row says that for this one person, this one capability
 * is different from the bundle: `granted` true adds it, false takes it away. Only differences
 * are stored, so a person on their role's defaults has no rows at all, and "reset to defaults"
 * is a delete rather than a rewrite.
 *
 * The permission is a plain string rather than a database enum, on purpose. The catalogue
 * grows with the product, and a capability added to `@repo/types` should not need a migration
 * before an administrator can hand it out. The service validates the string against the
 * catalogue on the way in; a row naming a capability that has since been retired is ignored
 * on the way out, which is the safe direction for that mistake to run in.
 *
 * Deleted with the user: an override for a removed account is an override for nobody.
 */
@Entity({ name: 'user_permission_overrides' })
@Unique('uq_user_permission_overrides_user_permission', ['userId', 'permission'])
// Notifications ask "who holds this capability", which reads the other way round.
@Index('idx_user_permission_overrides_permission', ['permission'])
export class UserPermissionOverrideEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid' })
  userId!: string;

  @ManyToOne(() => UserEntity, (user) => user.permissionOverrides, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user?: UserEntity;

  @Column({ type: 'varchar', length: 64 })
  permission!: Permission;

  @Column({ type: 'boolean' })
  granted!: boolean;

  /** Who last set it. Null once that administrator's account is gone. */
  @Column({ type: 'uuid', nullable: true })
  changedById!: string | null;

  @ManyToOne(() => UserEntity, { onDelete: 'SET NULL' })
  @JoinColumn({ name: 'changed_by_id' })
  changedBy?: UserEntity | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt!: Date;
}
