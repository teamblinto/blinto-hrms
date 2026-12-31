import { Column, Entity, PrimaryColumn } from 'typeorm';

/** SPEC §1.18. Per-user read or unread state of derived Inbox items; pruned after 90 days. */
@Entity({ name: 'notification_reads' })
export class NotificationReadEntity {
  @PrimaryColumn({ type: 'uuid' })
  userId!: string;

  @PrimaryColumn({ type: 'varchar', length: 200 })
  notificationKey!: string;

  @Column({ type: 'boolean', default: true })
  isRead!: boolean;

  @Column({ type: 'timestamptz', default: () => 'now()' })
  readAt!: Date;
}
