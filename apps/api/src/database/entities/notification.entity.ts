import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
} from 'typeorm';

import {
  NOTIFICATION_CATEGORY_VALUES,
  NOTIFICATION_TYPE_VALUES,
  NotificationCategory,
  NotificationType,
} from '../enums';
import { NotificationRecipientEntity } from './notification-recipient.entity';
import { UserEntity } from './user.entity';

/**
 * One thing that happened, worth telling somebody about.
 *
 * The message is stored rather than rebuilt on read: a notification describes a moment,
 * and re-deriving its wording later would let it change as the underlying record changes.
 * "Imran requested 3 days" must keep saying three days even after the request is edited
 * down to one, because that is what was announced at the time.
 */
@Entity({ name: 'notifications' })
@Index('idx_notification_created_at', ['createdAt'])
// Attendance is pruned on a retention schedule while everything else is kept, so the
// sweep needs to find rows by category and age together.
@Index('idx_notification_category_created', ['category', 'createdAt'])
export class NotificationEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({
    type: 'enum',
    enum: NOTIFICATION_CATEGORY_VALUES,
    enumName: 'notifications_category_enum',
  })
  category!: NotificationCategory;

  @Column({
    type: 'enum',
    enum: NOTIFICATION_TYPE_VALUES,
    enumName: 'notifications_type_enum',
  })
  type!: NotificationType;

  @Column({ type: 'varchar', length: 200 })
  title!: string;

  @Column({ type: 'varchar', length: 500, nullable: true })
  body!: string | null;

  /**
   * What clicking the notification should open.
   *
   * Deliberately not a foreign key: the row it points at may be archived, cancelled, or
   * pruned, and a notification that outlives its subject should still render rather than
   * block the delete. The client checks the target exists when it navigates.
   */
  @Column({ type: 'varchar', length: 40, nullable: true })
  entityType!: string | null;

  @Column({ type: 'uuid', nullable: true })
  entityId!: string | null;

  /** Who caused it. Null for anything the system did on its own, such as a timed release. */
  @Column({ type: 'uuid', nullable: true })
  actorUserId!: string | null;

  @ManyToOne(() => UserEntity, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'actor_user_id' })
  actor?: UserEntity | null;

  @OneToMany(() => NotificationRecipientEntity, (recipient) => recipient.notification)
  recipients?: NotificationRecipientEntity[];

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;
}
