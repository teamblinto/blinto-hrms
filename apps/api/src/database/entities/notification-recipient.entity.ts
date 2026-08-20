import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  Unique,
} from 'typeorm';

import { NotificationEntity } from './notification.entity';
import { UserEntity } from './user.entity';

/**
 * One person's copy of a notification.
 *
 * The audience is resolved when the event happens and a row is written per recipient,
 * rather than storing a rule and evaluating it on read. That is deliberate: someone
 * promoted to HR next month should not retroactively be notified of last month's leave
 * requests. Freezing the audience at write time is what keeps a notification a record of
 * who was told, instead of who would be told if it happened now.
 */
@Entity({ name: 'notification_recipients' })
@Unique('uq_notification_recipient', ['notificationId', 'userId'])
// The badge count is "how many unread for this user", so the index covers exactly that
// and skips the read rows entirely -- which will be the overwhelming majority.
@Index('idx_notification_recipient_unread', ['userId'], { where: '"read_at" IS NULL' })
@Index('idx_notification_recipient_user', ['userId', 'createdAt'])
export class NotificationRecipientEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid' })
  notificationId!: string;

  @ManyToOne(() => NotificationEntity, (notification) => notification.recipients, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'notification_id' })
  notification?: NotificationEntity;

  @Column({ type: 'uuid' })
  userId!: string;

  @ManyToOne(() => UserEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user?: UserEntity;

  /**
   * When the bell was opened with this notification in view.
   *
   * Separate from `readAt` because they answer different questions: seeing clears the
   * badge, since you have been told something is there. Reading clears the highlight,
   * which only happens once you actually open the item. Collapsing the two would mean
   * glancing at the bell wiped every highlight and lost your place.
   */
  @Column({ type: 'timestamptz', nullable: true })
  seenAt!: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  readAt!: Date | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;
}
